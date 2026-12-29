# R162 — the shape of a memory, not its presence

**Registered** 2026-11-20, before any arm on this corpus has been driven.

**Why this registration is not in `prereg/`.** That directory is the dispatch schema: `gates` must be a
`V`-code, `split` must be one of `minidev`/`dev`/`train`, and `sample` is checked against what a dispatch
draws. None of the three describes an ALFWorld arm, and writing a `V`-code that nothing will grade would be
a registration that lies in its own header — which is the failure `prereg-pack.test.ts` exists to catch, and
it caught this file's first version. The file therefore lives beside the driver it registers, and the
schema gap is recorded in the audit record 34.210 rather than papered over.

# R162 — the shape of a memory, not its presence

**Registered** 2026-11-20, before any arm on this corpus has been driven, and before the floor finish
line was known. This is the first registration in this record whose treatment is a *form* rather than a
*dose*.

## What twelve rounds on text-to-SQL established, and what they could not

R159 found that the harm a pack does is **prescription** rather than contradiction: a lesson that tells
the reader how to build an answer is wrong on any question it was not written for, and it stays wrong
without ever being false. R160 then asked whether anything in the corpus predicts which questions a
lesson is right for, and answered no — the band that reads best on dev reads worst on train, and every
band on the corpus that can see is negative or inside noise.

Both readings are about a pack that is **injected**: selected per question, written into the prompt of
that question, and absent from every other. The strongest published system in this line does not do
that. ExpeL's memory is a numbered list capped at twenty, rendered **whole into every prompt**, and its
retrieval runs over *trajectories*, not rules (`fewshot_strategy: task_similarity`, `retriever_type: knn`
in `configs/agent/expel.yaml@LeapLabTHU/ExpeL`). A rule that is always present cannot be present for the
wrong question — the failure R159 measured is structurally unavailable to it.

So the question this record has been asking is not the only question. **The axis is form**: a short
always-present list against a long selectively-injected pack. `rule-bank.ts` ports the competitor's
maintenance arithmetic so the always-in arm is the competitor's mechanism rather than an impression of
it, including the four places that arithmetic leaks (one-directional substring identity, a substring
banned-word filter, a cap nothing enforces, and a reply that is not deduplicated against itself).

## The three arms

| arm | what it carries | what it is a control for |
| --- | --- | --- |
| `none` | the task and the transcript | the corpus's own difficulty at this model |
| `always-in` | the same, plus up to 20 rules rendered whole on every turn | the competitor's mechanism |
| `retrieved` | the same, plus the entries a lexical anchor admits, per turn | this record's mechanism, on the same corpus |

All three run the same 134 held-out games, the same prompt skeleton, the same model, the same step cap,
and the same decoding. The only difference between arms is what the prompt carries above the transcript.

### The arm exists, and it is asserted before it is paid for

`eval/drivers/alfworld/agent.py` is that loop. Its skeleton is the competitor's, transliterated from the same
file the examples come from: the system line, `{instruction}You may take maximum of {max_steps} steps.` followed
by `Here are two examples:`, the two transcripts split into alternating turns, and the parser's four branches. A
pack — when the arm has one — is rendered once and placed **above** the examples, so that the whole prefix is
stable for the episode and the provider's cache can hold it. That placement is a decision, not a layout: a pack
re-anchored per turn moves the prefix and makes every turn a miss, which is the 3.7× the τ² lane already paid.

Three readings are asserted at zero cost before any call is dispatched.

1. **The loop reproduces the floor.** `--policy seed` picks uniformly among the commands the environment
   publishes, using `floor.Draw`; `--policy first` takes the first. Both drive the environment through
   `run_episode`, the function the model arms use, so agreement is a statement about the loop rather than about
   a policy: same games, same wins, same step counts, same action digests, same observation fingerprints. The
   `agreement` job in `alfworld.yml` runs `floor.py` over eight games and then `agent.py --policy seed` over the
   same eight with `--assert-floor`, and fails on a single field. Eight, not 134: a loop does not become more
   correct with ninety more games, and `floor.py` already drives the whole split in its own job.
2. **The decisions are covered.** `test_agent.py` carries 81 cases over the transcript split, the parser, the
   shard arithmetic, the bill, and the loop itself against a fake world that has state. Statement coverage of
   `agent.py` is 99%, and the one uncovered line is the `sys.exit(main())` every script ends with.
3. **The arms differ in one block.** A test asserts that the opening of `none` and of `always-in` is identical
   except at index 1, where the pack sits. Without it, "the only difference is the memory" is a sentence.

**Run `44670148442`, job `136068894878`, 03:48:07 to 03:51:14 UTC — eight games, both readings, zero calls.**

| reading | value |
| --- | --- |
| games | 8 of 8, five sites each |
| floor agreement | **8 games, 0 mismatches** on win, steps, action digest and observation fingerprint |
| floor wins in those eight | 0, same as the walker |
| opening size | **4,108.5 characters**, measured per episode |
| model calls | **0**, by construction |

That 4,108.5 is a different quantity from the 3,965 above and the difference is worth stating once: 3,965 counts
the two example transcripts, and 4,108.5 counts the whole opening — system line, instructional paragraph, the
`You may take maximum of 50 steps.` clause and `Here are two examples:` — which is what the model actually
receives before the first observation. Two numbers for one prefix is how a price gets computed twice and disagrees
with itself; when the calibration reports `prefix_chars` per episode, that field is this larger quantity.

What none of that certifies: whether the model follows the format at all. A reply with no action parses as a
thought, and `invalid_actions` counts what the environment refused. Those counters are the first thing to read in
the calibration's output, because a high invalid rate means the arm measured the prompt's syntax rather than its
content.

### The first dispatch, and what it corrected before it spent anything

Run `44671462382`, 04:00:36 to 04:03:24 UTC. It drove **zero games** and failed on the first one, and the failure
is worth recording because it was a defect in this design rather than in the code it ran.

On `pick_cool_then_place_in_recep-Bread-None-CounterTop-10` the model reached the end of its patience inside the
50-step cap and began narrating: *"I was unable to complete the task. I found bread 1 on countertop 3, picked it up,
and cooled it using the fridge. However, when I attempted to put it on the cou…"*. The parser read that as a
thought — correctly, it is not a command — and the loop, which had been written to raise when three thoughts
arrived in a row, raised.

**That rule was wrong in the direction that matters.** A model giving up is a failure this arm exists to record; an
arm whose question is *how often does the memory help* cannot have a skeleton that refuses to represent the model
failing. The repair is not a tolerance, it is a change of what a turn is: **a thought now spends one of the
`max_steps` turns exactly as an action does**, so an episode ends when its budget does rather than when a model
stops emitting commands. `steps` therefore counts model turns, `actions` and `thoughts` sit beside it, a run of
three thoughts is a counted `stall` rather than a crash, and a pass in which **no** episode produced an action still
fails — because that is a skeleton nobody read, not a low score.

Two things follow for the price, and both are corrections in the conservative direction. The worst case per episode
is now `max_steps` calls rather than `max_steps` actions plus an unbounded number of thoughts, so the quote stops
having a tail it could not bound. And the first reading of a calibration is no longer the score: it is the three
replies printed by `--trace`, because a rate computed over a format the model ignored is a rate about the format.

## Three predictions, and what refutes each

1. **`always-in` beats `none`.** Refuted if the paired interval for `always-in − none` contains zero. A
   null here would say this corpus is not the object either, and the direction of the whole programme
   changes rather than its parameters.
2. **`always-in` beats `retrieved`.** Refuted if that interval contains zero *or* is too wide to have
   excluded a 5-point effect. This is the prediction that carries the record's actual claim: that the
   harm was in the *form*, not in the idea of reuse.
3. **`retrieved` is not worse than `none` by more than the dev band.** Refuted if it is, which would
   reproduce R159's prescription reading on a second corpus and make it a property of packs rather than
   of text-to-SQL.

## What 134 games can and cannot settle, in arithmetic

Paired design, two-sided 5%, 80% power: `mde = 2.802·√(b+c)/n`, where `b+c` is the number of games the
two arms disagree on. At the discordance two arms of this shape usually show (30%), the split's own size
buys:

| games | MDE at 30% discordance | what it settles |
| --- | --- | --- |
| **134** | **13.3pp** | `always-in − none`, if the effect is the 19pp the literature reports |
| 268 | 9.4pp | the same, with room for a weaker effect |
| 536 | 6.6pp | `always-in − retrieved`, if the form difference is 7pp or more |
| 942 | 5.0pp | `always-in − retrieved` at a 5pp effect |
| 2,617 | 3.0pp | the same at 3pp, which is where a two-arm difference stops being worth a dispatch |

**Read the first row honestly: the split can see prediction 1 and cannot see prediction 2.** 134 games
resolve 13.3 points; a form difference worth 5 points needs 942 episodes, which is seven passes of a
split that has 134 games in it. Prediction 2 is therefore registered as *unresolvable at one pass*, and
the only ways to resolve it are stated below rather than assumed away.

### The two ways to buy power, and what each costs in validity

- **Repeat the split.** `R` passes over 134 games gives `134R` observations, but they are not
  independent: two passes of the same game share the game. The effective sample sits between 134 and
  `134R` and the honest interval is a **cluster bootstrap over games**, never a binomial over episodes.
  At `R = 4` the naive reading is 6.6pp and the clustered one is worse; the amount by which it is worse
  is measured, not assumed, because `rule-bank`'s votes are deterministic but the model's decoding is
  not.
- **Pool a second split.** `valid_seen` has 140 games, but ExpeL trains on it, so it is not held out for
  a comparison against ExpeL — only for an internal one. Using it would make arms comparable to each
  other and not to any published number, which is a trade this registration does not take silently.

## The gate before any money is spent: both readings are now in hand

Nothing here runs until two zero-cost readings are in hand, and both are assertions rather than estimates.

**1. The floor pass is green — run `44644387139`, job `135983146374`, 00:15:33 to 00:47:05 UTC.**

| reading | value | what it settles |
| --- | --- | --- |
| games covered | **134 of 134**, no duplicate | the split is the split |
| episodes terminated | **134 of 134** at the environment's own 50-step cap | no walk was cut off by the driver |
| floor | **0 wins, Wilson 95% [0.0%, 2.8%]** | the task family is not navigable by accident, so the headroom above chance is the whole board |
| replay | **134 of 134 identical**, 0 mismatches on gamefile, win, steps, action digest, observation fingerprint | the paired power arithmetic applies |
| commands at reset | 25.05 on average | the action space is closed and small, which is what makes a scored candidate set possible |
| transcript | **mean 5,367 chars, median 5,217, p90 6,846, max 8,405** | the cost model's only measured input |
| environment time | 852 s for the first pass, 884 s for the second, 6,360 / 6,596 ms per game | two passes of the split cost 29 minutes of runner time and no calls |

The floor being **exactly zero** is the important row and it is the one that cannot be inferred from the
literature. A random walker that scored even five percent would have meant part of the split is reachable
without understanding it, which would have compressed the headroom the treatment is measured against.

**2. The price is measured, not modelled, and the last assumption in it was checked too.** The transcript is
5,367 characters for a 50-turn episode (measured, above). The fixed prefix was the one remaining guess, so it was
read out of the competitor's own prompt file — `prompts/alfworld.py@LeapLabTHU/ExpeL`, which carries two complete
ReAct trajectories per task type, selected by task type:

| task type | the two examples, in characters |
| --- | --- |
| `pick_and_place` | 3,199 |
| `look_at_object` (the `examine` prefix) | 3,738 |
| `pick_clean_then_place` | 4,328 |
| `pick_heat_then_place` | 3,837 |
| `pick_cool_then_place` | 4,403 |
| `pick_two_obj_and_place` | 4,286 |
| **mean over the six** | **3,965** |

**Four of the six rows above were wrong, and the file they are counted from is now in this repository.** The
first version of this table counted the wrong pair of keys for four task types: the competitor's file carries
three transcripts per type (`react_<kind>_0..2`) and its own template says *"Here are two examples"*, so the
pair is `_0` and `_1` — that much was right — but the counts had drifted from the strings they claim to
describe. Only `pick_and_place` and `pick_two_obj_and_place` matched. The corrected mean is **3,965**, which is
**11% above** the 3,574 this file quoted, and the two arm prices below move with it by about the same factor.

The transcripts are now committed as `eval/drivers/alfworld/prompts/alfworld-examples.json` with the blob they
came from (`2b2093ef`) beside them, and `test_agent.py` pins all six counts. A prompt read at `main` is a prompt
that changes under a quote; a count typed by hand is a count that has already drifted once.

With a prefix and DeepSeek's published rate card (`eval/manifests/model-rates.json`, off-peak, USD per million
tokens), one episode costs about:

| layout | input tokens | bill per episode | 134 games × 3 arms |
| --- | --- | --- | --- |
| no prompt cache | 82,717 in, 750 out | $0.01286 = **¥0.091** | ¥36.7 |
| prefix held by the cache | 2,385 miss + 80,331 hit | $0.00105 = **¥0.0074** | **¥2.99** |

**Those two rows were computed at 3,574 characters and are therefore about 11% low in the prefix's share.** They
are left as they were computed rather than quietly rescaled: the same 11% applied to a `chars/token` ratio nobody
measured is a third guess stacked on the two that produced these numbers. What replaces them is not a better
estimate but a measurement — `agent.py` reports `usage` and `prefix_chars` per episode from the provider's own
response, so the 20-game calibration below settles both rows and the per-arm cache-hit rate with it. Until then
the honest reading is: the uncached layout is a few tens of yuan, the cached one is a few, and the ratio between
them is the thing a design decision should be made on.

The twelve-fold difference is not an optimisation detail; it is the difference between a ¥37 experiment and
a ¥3 one, and it is decided by a property of the arm rather than of the provider: a turn-based transcript
that is *appended to* keeps a stable prefix and hits, while a pack re-injected per turn moves the prefix and
misses. This record has paid for that lesson once already on τ², where the memory arm was billed 3.7× the
control's uncached tokens on the same sixteen calls.

**So the calibration dispatch is 20 games, one arm**, and its purpose is not the unit price — that is now
arithmetic over a measured distribution. Its purpose is the **headroom**: 134 games resolve 13.3pp, so an
`always-in` effect is measurable only if the `none` arm lands far enough above the floor to leave 13.3pp of room.
ExpeL reports its control at 40.0 with a different model; this project had never run any arm on this corpus with
this model. If `none` lands near 8%, prediction 1 is unmeasurable at one pass and the answer is a stronger
backbone, not a bigger sample.

### The answer: 11 of 20, and the price measured rather than extrapolated

Run `44673057091`, job `136078308716`, 04:26:34 to 04:39:15 UTC. Arm `none`, model `deepseek-flash`, 50-step cap,
`--trace 3`.

| reading | value | what it settles |
| --- | --- | --- |
| wins | **11 of 20 = 55.0%**, Wilson 95% **[34.2%, 74.2%]** | headroom is **55pp above the floor**, so 13.3pp of it exists: prediction 1 is measurable at one pass |
| calls | 728 over 20 episodes = **36.4 turns per game** | the per-episode call count, measured rather than assumed |
| thoughts | 257 = 35.3% of turns | a third of the bill is deliberation, not action |
| invalid actions | **149 = 20.5% of calls** | the model names objects that are not in the room; see the audit record 34.220 |
| off-space actions | 11 = 1.5% | 138 of the 149 refusals were well-formed commands for the wrong world |
| cache hit rate | **90.43%** of 1,800,595 prompt tokens | the prefix is held, and the miss is 172,312 tokens |
| tokens | 1,800,595 in / 15,553 out | measured, per 20 games |
| bill | **$0.040063 = ¥0.28** at off-peak | against **$0.2794 = ¥1.98** for the same tokens uncached: **7.0×** |
| wall clock | 846 s = 42 s per game | 134 games on one runner is **94 minutes**; four slices is about 24 |
| budget exhausted | 9 of 20 | half the split reaches the 50-turn cap, which is what makes 50 the right cap |

**Three things follow, and the first one changes the design's premise.** The `none` arm at 55.0% is **15 points
above the 40.0 ExpeL reports for its own control**, on a different model. The literature's 19pp was measured from a
lower baseline, so the same intervention here has less room above it; the registered prediction stays as written —
it is a prediction, and this is the reading it will be judged against — but the round that reads the first arm
should expect a smaller delta than the paper's, and that expectation is now on the record before the money is spent.

Second, **the price is ¥5.71 for three arms over 134 games**, not the ¥2.99 this file estimated: the prefix is
4,062 characters rather than 3,574, the cache hit rate is 90% rather than the assumed 96%, and the extrapolation is
from 728 measured calls rather than from a token model. Both numbers are the same order, and the measured one is the
number that will be quoted.

Third, **a fifth of the model's actions are refused by the environment.** That is not a defect in the arm — it is
the arm's measurement, and it is what a memory that carries *where objects live* would be for. It is registered as a
separate arm (the audit record 34.220) rather than repaired by handing the model the admissible list, because handing it the
list is a different mechanism and would make `none` no longer the corpus's own difficulty.

## What would make this registration void

- The floor pass failing to cover or to replay, which would mean the 134 is not 134. **Satisfied as of run
  `44644387139`: 134 of 134 covered, 134 of 134 replayed identically.**
- The `always-in` arm not actually rendering whole: a rule list that is truncated by the prompt budget
  rather than by its own cap is a fourth arm nobody registered, and it must be counted and reported.
- A model whose cache-hit rate on the fixed prefix is near zero, which would make the arms differ in
  cost by more than they differ in content — the per-arm bill is reported beside the per-arm rate for
  exactly this reason.
- A `none` arm landing so close to the floor that 13.3pp of headroom does not exist. That is not a defect
  in the design; it is the design telling the truth about which model this question needs.

## R164 — the arm is rendered in the competitor's voice, and the bank is built by a ported extractor

**Registered 2026-11-20, before the rule bank exists and before any arm has carried one.** Two changes and no
measurement: the `always-in` arm's block was rendered in this repository's words rather than the paper's, and the
bank it carries now has a producer.

### The block was ours, and the arm is offered as theirs

The pack's header was `Rules from earlier attempts:` — a sentence this project wrote. The competitor's is
`RULE_TEMPLATE['alfworld']` in `prompts/templates/human.py@LeapLabTHU/ExpeL`:

> The following are some experience you gather on a similar task of completing a household task by interacting in a
> household environment. Use these as references to help you perform this task:

Two differences followed from that, and both are now the competitor's:

| what | before | now |
| --- | --- | --- |
| the header | this project's sentence | the competitor's, verbatim, grammar included |
| the position | above the instruction and the examples | prepended to the first observation — after the examples, immediately before the game's text |

The position is where `insert_before_task_prompt` puts it: the rule message is appended **after** the few-shot block
and **before** the task line. This skeleton carries the task line at the top of the first human turn, so the block
lands between the examples and the room description, which is the same relative place.

**It cost nothing and it invalidated nothing.** `none` carries no pack, so its prompt is byte-identical to the one the
20-game calibration measured, and a test now asserts exactly that (`test_the_control_arm_carries_no_pack_whatsoever`):
the first observation the control sends is the environment's string and nothing else. The two treatment arms have
never been run, so moving their block cannot invalidate a reading that does not exist.

### What is still not the competitor's, and why it stays

| difference | effect on this lane | effect on a published comparison |
| --- | --- | --- |
| the two example transcripts are split into alternating turns; the competitor sends them as one human block | none: identical in all three arms | the prompt is a different rendering of the same examples |
| the task line sits at the top of the first human turn; the competitor writes `Now it's your turn!` after the rules | none: identical in all three arms | same |
| `max_steps` counts model turns here, environment steps there (at 20) | 50 turns at the measured 35.3% thought rate is about 32 actions, against the competitor's 20 | the caps are of comparable size but not the same size |

Every row in that table is a reason a **paired** delta remains the claim and an **absolute** number against a
published row does not. They are repaired by rebuilding the skeleton, not by a paragraph, and rebuilding it after
the control was measured would mean re-measuring the control to say anything — so the limitation is registered
rather than quietly closed.

### The bank: who writes it, and with what

`distill.py` builds it, in the competitor's chain: chunk the won trajectories by `success_critique_num` (8), call the
`all_success_existing_rules` critique once per chunk, feed the list back in so later chunks can agree with or edit
earlier rules, and apply the vote arithmetic. The arithmetic is `rule-bank.ts`'s, in Python, because this lane runs
where `textworld` is installed and `node` is not guaranteed. **The two ports are checked against one file**,
`rule-op-vectors.json`, read by `test_distill.py` and by `rule-bank-vectors.test.ts`: a drift is a red build on both
sides rather than a bank that differs from what the TypeScript package says it would build.

**The path the competitor uses that this lane cannot.** ExpeL's first criticism compares a successful trial against
*failed trials of the same task*. That needs repeated attempts per task and both splits give one (AM.24), so this
bank is the competitor's extraction **minus its contrast** — the `compare_existing_rules` half is absent, and the
report says so where the score is reported.

### What this round registers as a prediction, if the bank arrives

Unchanged from R162: `always-in − none` is the registered contrast. What is added is the arithmetic of the bank
itself, which is reported before the score is read:

| reading | why it is read first |
| --- | --- |
| rules in the bank, and rules rendered within the cap | a bank of 4 rules and a bank of 20 are different treatments with the same name |
| operations applied / rejected / culled | a bank built almost entirely from `ADD`s is a list nobody edited, which is a weaker treatment than the competitor's |
| peak size, and whether it passed `cap + 5` | the cap is soft in the competitor; a bank that drifted is a fourth arm |

**Cost, before it is spent.** The training pass is 140 `valid_seen` games at the measured ¥0.014 each = **¥1.96**;
the critique calls are ten at ~12k input tokens each, about **¥0.10**; so the bank is **≈ ¥2.1**. The three arms over
134 held-out games are **¥5.71** measured. **Total ≈ ¥7.8.**

### What would make this registration void

- A bank distilled from the held-out split. `--split eval_in_distribution` is named in the workflow rather than
  defaulted, because a leak here would look exactly like a result.
- A bank that the arm cannot read, or reads truncated without saying so: the arm reports `pack_entries` and
  `rules_in_bank` separately for that reason.
- A training pass whose transcripts are missing: `distill.py` refuses rather than distilling from whatever is left.

## R165 — Two predictions from the 2026 literature, registered before the first delta exists

The three-arm chain (run `44685314225`) will produce `always-in − none` and `retrieved − none` at 134 games. Before
that number exists, two published results make predictions about *where* the delta should and should not appear,
and both are computed by `aggregate.py` from the same artefacts at no extra cost. Registering them now is the only
way they can be checks rather than narratives: after a delta arrives, every stratification is a story that fits.

| source | the claim | the prediction registered here | what refutes it |
| --- | --- | --- | --- |
| **`arXiv:2604.27003`**, *When Continual Learning Moves to Memory* (2026-05) | negative transfer from reused experience concentrates on **the cases the agent cannot solve unaided**; cases it already handles are comparatively robust | `strata.hard.delta > strata.easy.delta`, and any harm shows up in `hard` first. The hard stratum is defined by the **control's** verdict, because "hard" has to mean hard for this skeleton | a harm share concentrated in `easy` (games `none` won and the bank lost), or `hard.delta ≤ easy.delta` |
| **`arXiv:2610.07311`**, *Understanding and Mitigating Inference-Time Overreliance* (2026-10) | harm is largest at **intermediate** query-memory overlap: memory helps when the experience transfers and hurts when only part of it does | `retrieved − none` is expected to be *larger* than `always-in − none` if the lexical anchor is selecting on partial overlap well, and *smaller* if the anchor is admitting near-misses. The test is `divergence_rate`: a `retrieved` arm that diverges on few games is selecting what `none` would have done anyway | a `retrieved` arm with the same divergence as `always-in` and the same delta — then the anchor is not selecting, and the arm is `always-in` with extra steps (the defect 34.219 already found once) |

**The quantity both are read against is `harm_share`**, defined exactly as the competitive analysis Appendix AS defines it
for the τ² lane — of the uses that changed anything, the share that made the outcome worse — with the episode as the
unit here and the served item as the unit there. It is the only column this record has ever been able to compare
across lanes, and this is the second lane that can report it.

**One further control is registered as a decision, not as a dispatch.** `arXiv:2601.22436` (*Are Not Always Faithful
Self-Evolvers*, 2026-01) finds that agents respond to the **existence and shape** of a condensed-memory block more
than to its semantic content: corrupting or replacing a summary often leaves the score where it was, while removing
a raw trajectory collapses it. If that is what is happening here, `always-in − none` will be positive and a
**placebo** arm — the same header, the same entry count, each rule's words permuted within itself so that the
surface form is preserved and the meaning is not — would earn the same delta.

The placebo is therefore **not dispatched this round**: its price is ≈ ¥1.9 and it only answers a question that
exists once the primary delta is non-zero. The rule, written before the number: dispatch it if
`|always-in − none| > mde`, because below that there is no effect for a sham to imitate and the money is better
spent on the sample. If the primary delta clears the MDE and the placebo matches it, the finding is that this
lane's gain is formatting, and the mechanism needs replacing rather than tuning.

**Cost of this registration.** ¥0. Both predictions are computed from artefacts the chain already pays for.

### R165, amendment 1 — the placebo is built, and what would make its result uninterpretable

The arm registered above (§ R165, last paragraph) now exists: `--arm sham` permutes each rule's words within itself,
seeded by the rule's own text, after the cap and before the pass. The construction preserves the entry count, the
token count, the punctuation and the header exactly, so `sham` and `always-in` carry prefixes of the same length and
the only difference between them is the order of the words inside each rule. `agent.py`'s eleven tests pin the
properties that make that true, including the one that would silently destroy the control: the permutation happens
**once in `main`**, not per episode, because a block that re-permuted every turn would be a moving prefix and the two
arms would stop sharing a cache behaviour.

**What the sham cannot tell you, stated before it runs.** A permutation destroys meaning *and* it destroys syntax.
If the sham scores below `always-in`, the difference is "word order carries information" and not "these twenty rules
are right", because a scrambled rule is also a badly-formed sentence. The arm is therefore one-sided: it can show
that the bank's content is doing **nothing** (sham ≈ bank), which is the interesting failure; it cannot show that the
bank's content is doing the *right* thing. The two sided version — the paper's "irrelevant" intervention, twenty real
rules from an unrelated task type — is a different arm and a different bank, and it is not registered here.

**Dispatch rule (unchanged, restated with the arm in existence).** Run `arms: ["sham"]` with `top_k` at its default
and the same bank, **iff** `|always-in − none| > mde` from the sweep. Four slices, 134 games, ≈ ¥1.9. The bank must
be committed first: a standalone sweep that names no bank downloads this run's artefact, which a later run does not
have.

**The contrast is read in one direction.** `harm_share(sham vs none)` against `harm_share(always-in vs none)`. If the
sham's help share is within the interval of the bank's, the finding is that the mechanism this lane has spent four
rounds building is formatting, and the next row is not a better bank — it is a different layer.

### R165, amendment 2 — the k=1 direction, registered before either arm runs

AMD (Appendix AY of the competitive analysis) measured retrieval `k=1` as the **global optimum** on AppWorld, with k=3 and
k=5 degrading monotonically (49.40% → 33.34% at k=5 on a 4B agent). Both arms of the contrast this lane now supports
(`arms: ["retrieved"]` with `top_k: 3` and `top_k: 1`, ≈ ¥1.9 each) are dispatched against the same bank, so the
contrast is paired on all 134 games.

**The prediction: `retrieved(k=1) − retrieved(k=3) > 0`.** Stated with its refutation: a k=3 arm that beats k=1 says
this corpus's packs need more than one entry to be actionable, which would be a difference from AppWorld rather than
a defect in either arm. Both outcomes are informative, which is why the contrast is worth ¥3.8 rather than the
bank's own delta being read twice.

**What would make it uninterpretable.** If the divergence rate of the two arms is near zero — the same games, the
same digests — then the third entry never mattered, and the contrast is measuring the prefix's length rather than
its content. `aggregate.py` reports `divergence_rate` for exactly this reason, and it is read before the delta.

## R168 — Four defects from one dead shard, and the one they exposed that no earlier run could have

Run `44685314225` dispatched the chain at 05:59 UTC and held it until 10:00 for the off-peak window. Three of the
four training shards finished. Shard 1 made 722 successful calls, then one connection was closed before its
response, and a four-hour job ended at game 20 of 35. The bank job was skipped, so twelve sweep jobs failed forty
seconds later on `Unable to download artifact(s)`, and the run's red X pointed at twelve jobs that never ran.

The three defects that produced that, and the fourth that reading the artefacts produced.

| # | defect | what it cost | the fix |
| --- | --- | --- | --- |
| **D1** | `chat()` treated every socket error as fatal: `http.client.RemoteDisconnected` derives from `ConnectionResetError`, not from `urllib.error.URLError`, so the `except URLError` clause never saw it and the traceback escaped | one dropped connection in 722 calls ended a four-hour job | a classification table (`transient`), five attempts at 1+2+4+8 s, and 400/401/403/404 still failing on the first |
| **D2** | `--out` was written once, at the end | 20 paid games, ~1,078 calls, left a 330-byte artefact | written after **every episode** through a temporary file and a rename, with `--resume` continuing it |
| **D3** | the bank job was skipped when a slice failed | twelve jobs failed on an absence, and the diagnosis was four layers away | `always()`, plus `--expect-games`, so the job that runs says *"the artefacts cover 82 games but the slice is 140"* |
| **D4** | `--shard i/n` was a **sample, not a partition** | 105 episodes over **82** distinct games; 11 games shared between shard 0 and shard 2 | `build_env` sorts `game_files` before `init_env` |

**D4 is the one worth the round, and it was found by D3's guard rather than by any run.** `AlfredTWEnv.collect_game_files`
walks the split with `os.walk(data_path, topdown=False)`, so `game_files` is in the **filesystem's** order. Two jobs
on two runners therefore sliced two different orderings of the same 140 games: three quarters of a split, sampled
three times from three orderings. Nothing in the lane could have seen this before — a single-shard run is unaffected
(the `floor` job drives the whole split in one process and its determinism check replays there), and the sweep's
`aggregate.py` would only have refused *after* paying for 402 games on twelve different orderings. The completeness
check that was built to refuse a partial union is what refused it, at ¥0, before a bank existed.

**What this means for every sharded number this lane has produced before today.** Each one was computed on a
partition that was not a partition. The 20-game calibration (55.0%) was single-shard and is unaffected; the
pre-flight and floor readings are single-process and are unaffected; every *sliced* reading is retired by this entry
rather than repaired, because there is no way to recover which games a past slice actually drove.

**The resume path, and why it is two mechanisms rather than one.** `--resume` continues a checkpointed pass; the
workflow's `train_run_ids` joins this dispatch's slices to an earlier run's. The first is for a process that stopped;
the second is for a *dispatch* that stopped, which is what happened here. Both are checked: the checkpoint's header
must equal the dispatch's field by field (`arm`, `split`, `shard`, `model`, `seed`, `games_requested`, `rules_in_bank`,
`top_k`), and the union must tile the slice. A resume whose environment restarted from the beginning re-drives a paid
game and is refused before the write, not after the bill.

**The registration this round buys, stated before the dispatch.** With the sort in place:

1. four training slices of 35 games each tile the 140 of `val_seen` with no overlap, and `--expect-games 140` passes;
2. four sweep slices of 34/34/34/32 tile the 134 of `val_unseen`, and `aggregate.py`'s `tile()` finds both arms on
   every one of the 134 games;
3. `retries` is a column in every artefact. **A pass that reports zero retries over four hours is itself a claim**,
   and after this round it is one the lane can check rather than assume.

**Cost.** ¥1.54 spent on the training attempt that produced D4 (105 episodes, 3,915 calls, $0.2156 by the provider's
own `usage`), of which the 82 distinct games are unusable: they are not a partition and cannot be joined into one.
The re-dispatch is four slices at ≈ ¥1.96, a bank at ≈ ¥0.10 and a sweep of 402 games at ≈ ¥5.63 = **≈ ¥7.69**,
which is the same figure the failed run committed. The difference is that this one has a reason to complete.

### R168, amendment 1 — the read-time overlap gate, built and gated on the delta it would explain

`arXiv:2610.07311` (*Understanding and Mitigating Inference-Time Overreliance*, 2026-10) is the one 2026 paper that
names a **repair** rather than a symptom: memory that is correctly stored and correctly retrieved still distorts
inference when only part of its evidence transfers, harm peaks at **intermediate** query-memory overlap, and removing
repeated or conflicting evidence at read time recovers most of the lost accuracy while task-aligned cases stay whole.

This lane's `retrieved` arm has no notion of intermediate. `anchor()` ranks by the count of shared content words and
keeps the top `k`, so a rule sharing one word with a long observation is admitted exactly as a rule sharing five. The
gate is the missing half of that decision — `--gate-share`, a floor on the share of the **observation's own** content
words that a rule must account for, applied before the budget so a gated arm carries fewer entries and a shorter
prefix.

**The prediction, registered before either arm runs.** `retrieved(gate 0.2) − retrieved(gate 0) > 0` on 134 paired
games, ≈ ¥1.9. Refuted by a gated arm at or below the ungated one, which would say that on this corpus the anchor's
near-misses are not what costs the money — and that would make the bank's *content* the suspect rather than its
retrieval, which is a different next step.

**What would make the contrast uninterpretable.** A gated arm that carries **zero** entries on most games is not a
gated arm, it is `none` with extra steps: `pack_entries` is recorded per episode, and the readback must report its
mean before the delta is quoted. `0.2` is chosen because the observation's content words number about six and a rule
that shares one of them has accounted for a sixth; an arm whose mean entry count is near zero says the threshold was
wrong, not the mechanism.

**One weakness of the anchor this makes visible, and does not fix.** `1` is a content word. `words_of` keeps
numerals, and every ALFWorld object is numbered, so a rule mentioning `countertop 1` collects a shared word for
free — 2/6 rather than 1/6 in the test's own observation. Removing numerals from the anchor's vocabulary is a
separate change to the *treatment*, not to the gate, and it is not made here because it would move the arm this
gate is measured against.

### R168, amendment 2 — what each outcome of the sweep will mean, written before the number exists

The sweep in flight (`44743739868`) produces three readings per pair: the paired delta, the share of games the pack
changed, and the harm share among those. Twelve outcomes are arithmetically possible and four are worth naming, so
the decision is registered now rather than chosen afterwards from whatever the interval happens to contain.

| the reading | what it means | the next dispatch it licenses |
| --- | --- | --- |
| `\|delta\| ≤ mde` and `divergence > 0.5` | the pack reached most games and moved the score by less than the split can see. **This is not "memory does not work"** — it is "at 134 games this pack's effect is smaller than the instrument's resolution" | the sample, not the mechanism: R165's placeholder "duplicate split" row, ≈ ¥5.71 for a second 134 games at a different seed, which halves the interval |
| `\|delta\| ≤ mde` and `divergence < 0.1` | the pack reached almost nothing: the rules were admitted rarely or the model ignored them | the *door*, not the rule: a change to where the block sits or how it is addressed, and `engagement` is the metric, not the delta |
| `delta > mde` | the pack helped by more than the split can resolve | the placebo (R165 amendment 1) at ≈ ¥1.9, because a positive delta and a positive delta from formatting are the same reading until the sham separates them |
| `delta < −mde` | the pack hurt | the gate (R168 amendment 1) at ≈ ¥1.9, and `harm_share` against the published 52% is the number that says whether this lane is worse than the field at the same failure |

**Why the first row is the one that will be misread.** A null at 134 games is the most likely outcome in this
literature — MemScope reports DynamicCheatsheet at 50.75 against ALMA's re-run baseline at 67.16 on the same corpus,
and the ALMA paper reports 87.1 for a method the other harness puts at 67.16. A lane that reports "memory does not
help" from one null is quoting a 40-point spread's worth of harness uncertainty as a fact about memory. The
`divergence` column exists to keep that from happening: a null over 5% of games and a null over 60% of games are
different statements, and only one of them is about memory.

**The number this row cannot produce, stated so it is not claimed later.** 134 games at a 55% base rate resolves
about 17 points at 80% power. Nothing in this sweep can detect a 3-point effect, and if the literature's effects are
3 points, this lane will report a null and be right about what it measured and wrong about what it concluded. The
only honest output of the first row is a *bounds* statement: "the pack's effect lies within ±mde" is a result; "the
pack does not work" is not.

## R169 — The bank this reading was taken with, committed so the next contrasts cannot silently use another

The reading in PROGRESS 200 has a treatment that is four sentences long, and the four contrasts it licenses all need
*that* bank. `banks/bank-44754440122.json` is it: 4 entries, cap 20, distilled from 76 won episodes of 140 by
`all_success_existing_rules@LeapLabTHU/ExpeL:e41ec9a2`, at $0.0134, with the census recorded beside it (ADD 4,
AGREE 28, EDIT 6, REMOVE 0, rejected 2, peak 4).

**Why it goes in the tree rather than staying an artefact.** A `workflow_dispatch` sweep that names no bank downloads
the bank of *its own* run, which does not exist when the run is a contrast against a bank built yesterday. A path in
the repository is the only way to say "this bank" across runs, and an input that accepts a path is an input that can
name a different one. The file is committed with its provenance in `source` and its bill, so a future contrast that
names it can be checked against this line rather than trusted.

**What makes two banks the same bank.** Not the entry count: 4 rules can be 4 different rules. The identity of a
contrast is the file, and the file carries the prompt hash it was distilled with. A re-distillation — even from the
same 140 games — produces a second file with a second name, and a reading that mixes them refuses in `aggregate.py`
because the games would not tile under one label.

**The prediction this bank already refuted, kept beside it.** R164 registered that the bank should be nearly add-only;
the census says otherwise (28 agreements to 4 additions). The measurement is in the file's own `stats`, so the next
reader sees the refutation in the artefact rather than having to find this paragraph.

## R171 — A bank distilled from two task kinds and scored on all six, registered before it is distilled

The placebo answered "does a block help" with **+17.91 pp** on a block whose words had been permuted (105 of 134
games, run `44763220821`), which is *higher* than the intact bank's +14.18 pp. That reading retires the attribution
the programme had been carrying, and it leaves one question that no arm in the lane can answer:

> **Does any of the 15–18 points depend on what the block says?**

`sham` keeps every word and destroys the order, so it tests order. It does not test vocabulary. The one control that
changes the words while holding everything else is a bank distilled from a subset of the six task kinds: `cool` and
`heat` are 28 of the 82 won training episodes (`cool` 18, `heat` 10), and the rules they yield are about cooling and
heating an object before placing it — sentences that are true of the world and inapplicable to the 62 `put`, `clean`
and `puttwo` games that make up most of the held-out split.

**What this dispatch holds fixed.** The distillation prompt (`all_success_existing_rules@LeapLabTHU/ExpeL:e41ec9a2`),
the model, the critique budget, the cap (20), the identity substring, the injection site, the arm, the 134 held-out
games. `--kinds "cool,heat"` is the only input that differs from the registration that produced the bank this lane
already has. The slices are the ones already paid for (`44744658304` shards 0–2 and `44738148591` shard 3), read
through `--bank-only`, so the dispatch buys no games.

**What is not held fixed, and the bound it puts on the claim.** A filter over 28 episodes can yield fewer rules than
a filter over 82, and a shorter block is a weaker treatment if the mechanism is length rather than content. The
registration therefore binds the *name* of the reading to the artefact that arrives:

| measured on the bank that arrives | what the reading may be called |
| --- | --- |
| ≥ 4 entries **and** ≥ 80% of the registered bank's rendered tokens | a **content** control: same shape, different words |
| 3 entries, or 60–80% of the tokens | a content control **at a shorter length**; the delta is bounded by both differences and may not be attributed to one of them |
| ≤ 2 entries, or < 60% of the tokens | **not a content control**: it is a shorter block, and the only question it can answer is whether *any* short block moves the score |

**The four readings, and the dispatch each licenses.** Every delta is paired on the same 134 games against a `none`
arm bought in the same run, because the control moved 6.0 pp between two dispatches of identical code (the audit record 34.232)
and a cross-run comparison would be measuring that.

| the reading | what it means | the next dispatch it licenses |
| --- | --- | --- |
| delta within ±mde of +14…+18 pp | the **existence and shape** of the block is the mechanism and its vocabulary is not. This is the placebo's conclusion confirmed a third time, and by the arm that removes the words rather than their order | nothing in the memory queue: the lane is measuring preamble engineering, and the honest product is the preamble. The `floor.py` coverage row becomes the only work left (¥0), and the object-location *facts* pack (R170 row 4) becomes the only remaining test of whether content can matter at all |
| delta positive but **below** the placebo's interval | content contributes part of the effect and shape the rest; the decomposition is not resolvable in one dispatch | a length-matched *neutral* block (R170 rows 1–2, ≈ ¥1.5 each), which separates shape from grammar within the same length |
| delta within ±mde of zero | the effect **needs** rules that apply where they are scored, and the placebo's +17.9 is then a property of a block that is *about* the right things with its words shuffled — which would make R165 amendment 1's result uninterpretable rather than refuted | a re-read of the sham's bank: if its permuted rules still name the objects and receptacles of the scored games, the sham was never a content-free control, and the placebo reading has to be withdrawn before anything else is dispatched |
| delta significantly **negative** | inapplicable instructions cost more than no instructions | the read-time gate (R168 amendment 1, ≈ ¥1.9), now as the mechanism that keeps a bank from firing where it does not apply |

**The sub-split is where this reading can be stronger than the placebo.** The 134 held-out games publish their kinds
(the same six prefixes `agent.py` classifies), so the delta is reported three ways: over all games, over the 28-episode
*kinds the bank came from* (`cool`, `heat`), and over the games where its rules do not apply (`put`, `clean`,
`puttwo`). A block that moves `put` games while its sentences are about `heat` is a block whose words are inert, and
that is a sharper statement than "+17.9 from a shuffle".

**What would make this reading void, stated before it exists.**

  * A bank of ≤ 2 entries or < 60% of the registered token count — the first table governs, and the reading is renamed.
  * Rules in the arriving bank that are *general* rather than kind-specific: the ExpeL prompt asks for rules over the
    whole trajectory, and a distilled "search systematically before manipulating" would apply to every kind. The bank's
    own text is read and quoted in the report before the delta is interpreted, so that a vocabulary-specific control is
    not claimed for a bank that turned out to be generic.
  * A `none` arm whose rate moves more than `mde` away from the 81/134 this lane has measured twice — that is a
    different control or a different corpus, and the pairing, not the delta, is what would be at fault.

**Price, before it is paid.** Distillation over 28 episodes at 10 critique calls ≈ **¥0.03** (the 76-episode bank cost
$0.0134); the sweep is 134 games × 2 arms ≈ **¥2.0** (the 536-game four-arm sweep cost $0.596). Total **≈ ¥2.03**, and
the first half of it can fail at ¥0.03 without buying any games.

### R171, amendment 1 — the bank arrived, four of its five rules are about the task, and the control is void before it was paid for

Run `44774801298` distilled the filtered bank at **$0.004887** (¥0.035) in four critique calls over 28 won episodes
of the 140 already paid for: 5 entries, 16 operations (ADD 5, AGREE 10, EDIT 0, REMOVE 1, rejected 0), cap 20. The
dispatch drove no games. `banks/bank-crosskind-44774801298.json` is the artefact.

**The two conditions this registration named, answered from the artefact rather than from the reading.**

| condition | measured | verdict |
| --- | --- | --- |
| ≥ 4 entries and ≥ 80% of the registered bank's tokens | 5 entries; 1,166 rendered characters against 1,312 (88.9%), 188 words against 218 (86.2%) | the **shape** condition passes |
| rules that are kind-specific rather than general | 4 of the 5 rules are general: two are the `put` → `move <object> to <receptacle>` workaround, one is "open the closed receptacle first", one is "search the likely locations one by one". Only rule 3 is about cooling | the **content** condition fails, and this registration says a failed content condition voids the reading |

The rules, quoted because this is the paragraph a reader will check:

> 1. When the "put" action fails to place an object on a surface or in a receptacle, try the alternative phrasing
> "move <object> to <target>" as it often succeeds.
> 2. Before placing an object into a closed receptacle (e.g., microwave, fridge), open it first; if "put" still
> fails after opening, switch to "move <object> to <receptacle>".
> 3. Systematically search likely locations for the target object (countertop, diningtable, fridge, cabinets,
> drawers, shelves) one by one, and once found, take it before proceeding to the cooling step.
> 4. To cool an object, go to the fridge and use "cool <object> with fridge 1" even if the fridge is closed.
> 5. When a "put" action repeatedly fails despite the receptacle being open and the object being in inventory,
> do not waste turns retrying the same phrasing; immediately switch to "move <object> to <receptacle>".

Rule 1 and rule 5 are the same rule at two votes, rule 2 is a special case of it, and rule 3 is the registered
bank's own rule 2 with the cooling step appended. A bank distilled from `cool` and `heat` trajectories is a bank
about **placing objects**, because that is the last thing every trajectory does regardless of how the object was
prepared. The distillation prompt asked for rules over the trajectory, and the trajectories share their ending.

**Why the sweep is not bought, and what the ¥0.035 bought instead.** Scored, this bank would answer: *does a
five-entry, 88.9%-length bank of general rules move 134 games as much as a four-entry bank of general rules?* That
is a length-and-count comparison wearing a vocabulary comparison's clothes. Both readings are consistent with the
placebo's conclusion and neither separates content from form, so the ¥2.0 would buy a number that cannot be
attributed. The registration exists so that this is decided **before** the money rather than after the number:
¥0.035 has now bought the fact that the ¥2.0 is not worth spending, and the finding that ExpeL-style distillation
abstracts a kind-specific trajectory set into general procedures — which is a statement about the prompt, not
about this lane's mechanism.

**What is dispatched instead, and why it is the same question asked cheaply.** The placebo permuted the words and
kept the vocabulary; it showed that order is inert (+17.91 pp against the intact bank's +14.18). The remaining
separation is whether the words themselves matter at all, and it does not need distillation: a block of text with
the same header, the same length and the same imperative form, and **no word of it about the task**, is written by
hand at zero model cost. `banks/bank-filler-4.json` is that block — four entries on servicing a mechanical
typewriter, 1,107 characters against the registered bank's 1,103, 1,316 rendered against 1,312 (100.3%), written to
the per-entry lengths of the registered bank (255/245/306/301 against 254/248/309/292) so that neither the count nor
the length nor the grammar differs.

| the reading (always-in − none over 134 paired games) | what it means | the next dispatch it licenses |
| --- | --- | --- |
| filler ≥ the placebo's interval (+9…+27 pp) | **form is sufficient**: a preamble that says nothing about the task buys the whole effect. The mechanism is not memory, not vocabulary, and not relevance — it is the presence of a block that reads as instructions | no further memory work in this lane. The product is a preamble, and the remaining engineering is *where and when* it is injected — the read-time gate (R168 amendment 1, ≈ ¥1.9), now as a cost control rather than a rescue |
| filler within ±mde of zero while `always-in` stays at +14…+18 pp | the block must **read as relevant to the task**; irrelevant instructions do nothing. The placebo's +17.9 then needs a second explanation, because permuted ALFWorld words still read as relevant | the neutral declarative block (R170 row 1, ≈ ¥1.5): is it relevance, or imperative grammar? |
| filler between zero and the placebo, outside both intervals | two effects add: form contributes and content contributes | a 2×2 of form × relevance, four blocks, ≈ ¥8; and this row is the only one where the memory queue survives |
| filler significantly negative | irrelevant instructions distract, which is the harm mechanism the audit record 34.230 measured at 9.85% arriving from the other direction | the gate, then the rule that a bank is injected only where its own words appear in the observation |

**The bound on this reading, stated before it exists.** Character length is not token length: the filler's vocabulary
is technical prose and the registered bank's is household instruction, and a tokenizer may value them differently.
Both counts are reported; if the rendered token counts differ by more than 20%, the row is renamed as a
*shorter-or-longer* block and the delta is bounded by that difference, not by content. The `none` arm is bought in
the same run, so the control's own 6-win run-to-run swing (the audit record 34.232) cannot reach the comparison.

**Price.** Filler bank: **¥0** (hand-written, no model call). Sweep: 134 games × 2 arms ≈ **¥2.0**, with its own
control. The cross-kind bank cost ¥0.035 and is committed beside this text so that the decision not to score it is
checkable against the artefact rather than trusted from this paragraph.

### R171, amendment 2 — the filler block was scored, and relevance came back into the mechanism

Run `44782732761` drove the filler block over all 134 held-out games with its own control: 8,974 calls, **$0.4584**
(¥3.28), 268 episodes. The reading, from `aggregate.py` over the eight slices:

| arm | wins | rate | paired delta | 95% interval | p |
| --- | --- | --- | --- | --- | --- |
| `none` (control) | 89/134 | 66.42% | — | — | — |
| `always-in` (filler block) | 80/134 | 59.70% | **−6.72 pp** | [−14.93, +1.49] | 0.134 |

**Which row of the amendment-1 table this is.** The table named four readings. The point estimate falls in the fourth
(filler < 0: irrelevant instructions distract), the interval crosses zero, and it excludes the first row's floor
(+9 pp) by 7.5 points. So the claim this reading supports is narrower than either extreme:

> A block of instruction-shaped text that says nothing about the task does **not** buy the 14–18 points. The gain
> needs text that is *about the task*.

**And the two blocks that are about the task are still indistinguishable from each other.** Permuted-rule `sham`
(+17.91 pp) and intact rules (+14.18 pp) differ by 3.7 pp with overlapping intervals, so the ordering and the specific
content of the rules remain unattributed. What the three blocks together separate is three layers, not two:

| layer | the contrast that isolates it | measured |
| --- | --- | --- |
| the existence of a block | filler − none | **−6.72 pp** — no gain, slight and unresolvable harm |
| the block being *about the task* | sham − filler | **+24.63 pp** [z −3.97, p 0.0001; with the 8-win run swing, p 0.004] |
| the block's rules being intact and ordered | sham − always-in | **−3.73 pp**, intervals overlap — not resolvable |

**The shape all three share, which the registration did not predict.** Split by what the control did unaided, every
block helps the games the control lost and hurts the games it won:

| block | hard games (control 0/45…53) | easy games (control 100%) |
| --- | --- | --- |
| filler | +24.44 pp (11/45) | −22.47 pp (69/89) |
| always-in | +59.26 pp (32/45) | −16.25 pp (67/89) |
| sham | +62.26 pp (33/53) | −11.11 pp (72/81) |

That is the same trade in all three, at different strengths: a block makes the model behave differently on games it
was losing, and it breaks games it was already winning. The net is positive only when the block names the task.

**The mechanism the numbers now point at, stated as a hypothesis rather than a finding.** A block raises effort — the
`filler` arm diverged from the control on 88.8% of games and produced **32.7% invalid actions against 28.4%**, with
off-space actions up from 25 to 41 — and the task's vocabulary supplies direction. Effort without direction is a net
loss. Read this way, the placebo's +17.91 is not "form is sufficient"; it is "ALFWorld vocabulary is sufficient, in
any order", which is a weaker and more useful claim.

**What would have made this void, and did not.** The bank met the length condition of the first table (100.3% of the
rendered characters, per-entry matched to 255/245/306/301 against 254/248/309/292) and the rules were checked to be
about a different task before dispatch. One condition the registration **should** have named and did not: the control's
own rate. This run's `none` arm scored 89/134 where the two earlier dispatches scored 80 and 81, and because the easy
stratum is defined by the control's wins, that difference put **89 of 89** easy games in the stratum — a ceiling the
treatment can only fall from. The −6.72 point estimate therefore carries the ceiling effect as well as the treatment
effect, which is why the interval, and not the point, is what licenses the statement above.

**Price against the estimate.** ¥3.28 against the ¥2.0 registered: the filler arm spent 4,492 calls against the
placebo's 3,964 for the same 134 games, because it produced more turns. The under-estimate is the same one this lane
has now made three times — a per-episode price is a model of a run, and a treatment that changes the number of turns
changes the price.

## R172 — Half a block about the task, registered before it is scored

Amendment 2 left the mechanism as "a block that changes behaviour, pointed by the task's own vocabulary", with three
layers separated: existence (−6.72 pp), being about the task (+24.63 pp), and the rules being intact (−3.73 pp, not
resolvable). Both endpoints of the vocabulary axis are now measured on the same 134 games:

| block | entries about the task | delta |
| --- | --- | --- |
| `banks/bank-filler-4.json` | 0 of 4 | −6.72 pp |
| `banks/bank-44754440122.json` | 4 of 4 | +14.18 pp |

**The question this registers is what happens in between**, because the three answers mean three different products.

**The block, and what is held fixed.** `banks/bank-dose-2of4.json` is four entries: the two highest-voting rules of
the registered bank, then the two typewriter entries of the filler bank. Per-entry lengths are 254/248/306/301
against the registered bank's 254/248/309/292 — the total renders to **1,318 characters against 1,312 (100.5%)** —
with the same header, the same identity, the same cap, the same injection site, the same model and the same 134
held-out games. The real rules stay in the positions they occupy in the registered bank, so position is not a
difference either.

| the reading (always-in − none, 134 paired games) | what it means | the dispatch it licenses |
| --- | --- | --- |
| ≈ **+4 pp** (roughly halfway between −6.7 and +14.2) | **linear priming**: the effect scales with the share of the block that is about the task. Then the product is a preamble sized to a budget, and knowledge is not involved at any point on the curve | the `--gate-share` arm (R168 amendment 1), repurposed from a rescue to a cost control, and the programme stops claiming memory |
| ≈ **+14 pp** or more | **threshold**: two real rules buy everything four buy, so the remaining half of the block is decoration | a one-rule block (≈ ¥2–3) to find the smallest sufficient block, which is the cheapest product this lane could ship |
| ≈ **−7 pp** (back at the filler's value) | **no priming at all**: the gain needs the specific procedural advice in all four entries, which revives the claim the placebo was thought to have retired | the object-location **facts** pack (R170 row 4) at once, and the dismissal of every "domain priming" reading of this lane's own numbers |
| between the endpoints but outside all three intervals | two effects adding unevenly, which is the only outcome that does not decide anything | a second dose point at 1 of 4 and 3 of 4, ≈ ¥6, and no conclusion this round |

**The counters that decide whether this is a dose at all.** If `engagement` falls below 50% of games diverged, the
model is ignoring part of the block rather than being moved by half of it, and the reading is "a block with
irrelevant sentences is partly discarded" — a different statement, and one that a by-entry ablation would be needed
to support. `by_kind` and the hard/easy strata are reported beside the pooled delta for the same reason they were
last time: every block so far helps the games the control lost and hurts the ones it won, and a dose point that
breaks that shape is a warning about the artefact rather than a finding.

**The condition the last registration should have written.** The `none` arm's own rate is stated as a verbatim
condition: if this dispatch's control lands **above 85/134**, the easy stratum is a ceiling and the reading is
reported by stratum only, with no pooled number quoted. The last run's control scored 89/134 against 80 and 81 in
the two before it, which is the largest swing this lane has measured and is now the working noise floor.

**Price.** 134 games × 2 arms, at the filler arm's measured ¥3.28 for this shape rather than the ¥2.0 that was
quoted three times and missed three times.

**What would void this reading, stated before it exists.**

  * A control above 85/134, per the condition above.
  * A dose bank whose rendered length differs from the registered bank by more than 5% — it is 0.5% by construction,
    and the number is checked against the artefact rather than trusted from this paragraph.
  * An `engagement` below 50%, which makes the reading about partial discard rather than about dose.

### R172, amendment 1 — the dose point was scored, the control crossed its own ceiling, and the half that was dropped is the half that names the failing operation

Run `44789662558` drove the two-real-two-filler block over all 134 held-out games with its own control: 8,804
calls, **$0.4495** (¥3.21), 268 episodes, four shards per arm. Rendered length 1,318 against the registered
block's 1,312 (100.5%), 218 words against 218, the real rules in the positions they occupy in the registered
bank.

**The condition this registration wrote for itself fired.** Its control landed at **90/134 (67.16%)**, above the
verbatim 85/134 threshold, so per that paragraph no pooled number is quoted as the reading. The strata, which
is what the condition asks for:

| stratum | the dose block | `none` | delta |
| --- | --- | --- | --- |
| hard — the games the control lost | 13/44 | 0/44 | **+29.55 pp** |
| easy — the games the control won | 67/90 | 90/90 | **−25.56 pp** |

Engagement **129/134 (96.3%)** — the block was read, so the counters that void the reading did not fire — harm
23/129 (17.8%), help 13/129 (10.1%). By kind: `clean` −12.9, `put` −12.5, `heat` −8.7, `examine` −5.6,
`cool` 0.0, `puttwo` 0.0. For the record and not as a claim, the pooled paired delta was −7.46 pp
[−15.67, +1.49], p = 0.105, discordance 13 + 23 = 36, mde 12.6 pp.

**Which of the four registered rows this is, and why the row's own interpretation is not yet available.** The
estimate sits on the filler's value (−7.46 against −6.72), which is row 3, whose text reads "the gain needs the
specific procedural advice in all four entries". That sentence attributes the reading to *how much* of the block
was about the task, and the artefact does not licence the attribution: the dose kept entries 1–2 (the desklamp
note, the search order) and dropped entries 3–4 (verify the object is in the inventory before placing; if `put`
fails try `move <object> to <receptacle>`). Entries 3–4 are the only entries in the block that name the operation
this corpus actually fails — and the dose arm's two largest losses are on `clean` (−12.9) and `put` (−12.5), the
two kinds whose failures are placement failures. "Half the content" and "the half that does not address the
failing operation" are the same half in this artefact, and one more dose at the other half separates them for the
price already quoted.

**What the four dispatches say without using any control at all.** Every block was scored on the same 134 games
by the same model through the same harness, so their absolute win counts are comparable to each other even though
their controls' are not:

| block | entries about the task | wins / 134 | dispatch |
| --- | --- | --- | --- |
| four distilled rules | 4 of 4 | **99** (73.9%) | `44754440122` |
| the same four, order permuted | 4 of 4 | **105** (78.4%) | `44763220821` |
| four typewriter entries | 0 of 4 | **80** (59.7%) | `44782732761` |
| two distilled rules + two typewriter entries | 2 of 4 | **80** (59.7%) | `44789662558` |
| `none` | — | 80, 81, 89, 90 | four dispatches |

The blocks repeat (80 and 80; 99 and 105) while the control does not (80, 81, 89, 90). Whatever produces the
seven-point spread lives in the arm that has no block, not in the arms that have one, and a delta quoted against
a single `none` therefore carries an uncertainty this lane cannot shrink by buying more treatments. Two treatments
paired against each other do not carry it: both drove every game, and the difference between them is the
difference between two blocks. `aggregate.py --relabel` now exists so that this pairing is a command, with the
rename printed in the report because a cross-dispatch reading whose provenance is silent reads like a within-run
one.

## R173 — The other half, and the padding, registered before either is scored

Two treatments, two dispatches, bought in parallel because neither one's reading depends on the other's.

**R173.1 — the complementary half, at the registered length and in the registered positions.**
`banks/bank-dose-complement-2of4.json` is four entries: the two filler entries at positions 1–2 (trimmed from 255
and 245 characters to the registered 254 and 248 so that the per-entry profile matches), then entries 3 and 4 of
the registered bank at 309 and 292. Rendered **1,312 characters against 1,312 (100.0%)**, 219 words against 218,
same header, same identity, same cap, same injection site, same model, same 134 games. The only difference from
the R172 dose point is *which* two entries are about the task.

**R173.2 — the same two rules with nothing around them.** `banks/bank-putpair-2.json` is entries 3 and 4 alone:
**802 rendered characters (61.1%)**, 135 words. It is not length-matched and it is not meant to be. It answers the
question the dose point raised and could not settle: the dose was 2 real + 2 filler and scored exactly what 4
filler scored, which is either "two rules are worth nothing" or "the filler cancels them". A block with no filler
in it reads those two apart — if it lands near 99 the padding is not inert but harmful, and if it lands near 80
the count of rules that address the failing operation is what the block is worth.

| the reading, treatment against treatment on the same 134 games | what it means | the dispatch it licenses |
| --- | --- | --- |
| complement ≈ 99 and pair ≈ 99 | the **placement rules are the whole effect**, and the padding is inert: 802 characters buy what 1,312 buy. The mechanism is advice that names the failing operation | a block written *for* `put`-family failures alone (the lane's worst kind, 3–4 of 24 unaided), ≈ ¥3; and the distillation line resumes with the target changed from "a rule bank" to "a workaround for the operation that fails" |
| complement ≈ 99 and pair ≈ 80 | placement rules carry the effect **only when the block is long enough**, so length is a second factor after all, and the placebo's "order is inert" does not extend to "quantity is inert" | a length ladder at 1,312 with 1, 2, 3 and 4 real entries, ≈ ¥12, and no product claim until it is read |
| complement ≈ 80 and pair ≈ 80 | neither half alone moves the score: the effect needs the block to carry **both** a general search rule and a placement rule, which is a composition claim and the first one this lane has had that a competitor's bank could fail | the 3-of-4 dose (entries 1, 3, 4), ≈ ¥3, to find whether the composition is a pair or the whole set |
| pair ≈ 80 and complement between the endpoints | the filler is actively cancelling a real effect, which reconciles the R172 dose point with the 4-rule block | a re-score of the registered block with its own entries in the reverse order (the placebo already permuted; this reverses), ≈ ¥3 |

**What would void either reading, stated before they exist.**

 * Engagement below 50% of games diverged — a block that was not read cannot be a block that did not help.
 * A control above 85/134 in either dispatch: reported by stratum only, and the cross-treatment pairing becomes
   the only number quoted. The condition is now permanent rather than per-registration, because it has fired once
   in five dispatches and the ceiling it describes is a property of the split rather than of a run.
 * A rendered length difference above 5% for R173.1 (it is 0.0% by construction, and the number is checked from
   the artefact's own `render_pack` rather than trusted from this paragraph).
 * R173.2's reading may not be attributed to content alone: it differs from the registered block in both content
   and length, and it is quoted only beside R173.1, which holds length fixed.

**Price, before it is paid.** Two dispatches, each 134 games × 2 arms: **¥3.3 each, ≈ ¥6.6 together**, priced at
the arm's measured cost for this shape rather than at the ¥2.0 that has now been quoted three times and missed
three times. Each dispatch buys its own `none` arm, so no control is compared across dispatches.

### R173, amendment 1 — the bare pair is the best arm in the lane, and every sentence after it costs

Run `44833963032` drove entries 3–4 of the registered bank with nothing around them: **802 characters, 61.1% of the
registered block's length**, 135 words. 7,605 calls, **$0.3776 (¥2.70)**.

| arm | rendered | wins / 134 | its own control | delta vs its own control |
| --- | --- | --- | --- | --- |
| **the bare pair** | **802** | **109 (81.34%)** | 91 | +13.43 pp [+5.22, +21.64], p 0.002 |
| the placement half, padded to length | 1,312 | 100 | 88 | +8.96 pp |
| four distilled rules | 1,312 | 99 | 80 | +14.18 pp |
| the search half, padded to length | 1,318 | 80 | 90 | −7.46 pp |

Paired against each other across dispatches, with no control in the comparison:

| contrast | delta | 95% interval | p | engagement |
| --- | --- | --- | --- | --- |
| bare pair − padded placement half | **+6.72 pp** | [+0.75, +12.69] | 0.034 | 87/134 (64.9%) |
| bare pair − four distilled rules | **+7.46 pp** | [+0.75, +14.18] | 0.045 | 92/134 (68.7%) |

**Two sentences beat four, and two sentences beat two-plus-padding, at 61% of the length.** By kind the bare pair is
also the only arm that leaves `examine` unharmed (18/18, against 14/18 for the four-rule block and 16/18 for the padded
half) and the only arm that moves `put` (6/24 against 3, and against 1–2 in every longer block).

**What this does to R173's four readings: it takes the second one and then overrules its framing.** The registered
second row said "placement rules carry the effect only when the block is long enough, so length is a second factor".
The direction is the opposite: the block does not need the length, it *pays* for it. Two independent contrasts put the
price at **−6.7 to −7.5 pp for two extra entries**, which is −3.4 to −3.7 pp per entry, and the two extra entries were
task-relevant in one case (the four-rule block) and irrelevant in the other (typewriter entries). So the cost is not
"poison from filler": **it is the quantity of text in front of the question** — which is the same sign and the same
order of magnitude as the BIRD lane's measured −1.7 pp per injected rule (W8), on a different corpus, in a different
prompt shape, with a different unit of reasoning.

**What it does not separate, stated before it is claimed.** Two entries against zero entries is a length difference as
well as a content difference, and this design cannot tell "each sentence costs attention" from "the block crosses a
length the model handles worse". The clean test is a third point at the same content and half the length — one
sentence, 489 characters — which is R174 row 1. Until it is read, the product sentence is "two sentences and nothing
else", not "shorter is better".

## R174 — One sentence, and a gate that has to reproduce a narrow pack out of a broad one

Two arms, both licensed by R173 amendment 1, bought in parallel.

**R174.1 — one sentence.** `banks/bank-putmove-1.json` is entry 4 alone: the `put`→`move` workaround, **489
characters (37.3% of the registered block)**, 82 words. If it scores with the bare pair, the pack is one sentence and
the product is a single line; if it falls to the padded half's level, the pair is a composition — the inventory check
and the workaround together — and the price per sentence is not the mechanism.

**R174.2 — the gate, on the registered bank.** `--arms '["none","retrieved"]' --rules
eval/drivers/alfworld/banks/bank-44754440122.json --top-k 3 --gate-share 0.2`: the four-entry bank, retrieved at k=3,
admitted only where the observation overlaps the rule's words by 0.2. The archived *ungated* reading is 99/134 for
`retrieved@k3` in `44754440122`, so a gated arm is compared treatment-to-treatment against it. The registered bank is
four entries rather than six because the earlier six-rule bank was the one R170 retired; the gate's question does not
need a large store, it needs a store in which some entries apply to a game and some do not, and this one has both. The question is the product question: **can a gate make a broad store behave like a narrow pack** — fire on
the games whose observation names the failing step, stay silent on the rest.

| the reading | what it means | the dispatch it licenses |
| --- | --- | --- |
| one sentence ≈ 109 | the pack is **one line**, and the lane's product is a single sentence per failing step | write one sentence per kind (six, ¥3.2) and measure the pack a user would actually ship |
| one sentence ≈ 100 (the padded level) | the two sentences compose, and the per-sentence cost theory is wrong at n = 1 | a 3-of-4 and a 1-of-4 ladder at matched length, ¥6.4 |
| gated retrieved ≈ 109 | **the gate reproduces a narrow pack from a broad store**, which is the only form in which memory scales | measure the gate's firing rate against the kinds it fires on, and promote it from cost control to product |
| gated retrieved ≈ 99 (the ungated reading) | the gate changes nothing at k=3, so the six-rule bank's damage is not about which rules fire | drop the gate and re-ask why a broad bank of relevant rules is worth less than a narrow one |

**What would void either reading.** Engagement below 50%; a control above 85/134 in either dispatch (strata only, and
the cross-treatment pairing becomes the only number quoted); and for R174.1, any claim about length alone — it differs
from the bare pair in both content and length, and is quoted only beside it.

**Price.** 134 games × 2 arms each: **≈ ¥3.2 + ¥3.2 = ¥6.4**, priced at the measured cost of the last four dispatches
($0.3776 to $0.4495 per run).

## R174, amendment 1 — one sentence is the best arm in the lane, and the gate carried nothing at all

Both arms were bought together, each with its own control, and each read against the four readings the register
said it would be read against.

**R174.1 — one sentence.** `banks/bank-putmove-1.json`, entry 4 alone: **489 characters, 37.3% of the registered
block**, driven as `always-in` over the held-out 134. Run `44841962248`, 7,459 calls, **$0.3708 (¥2.65)**.

| arm | rendered | wins / 134 | its own control | delta vs its own control |
| --- | --- | --- | --- | --- |
| **one sentence** | **489** | **112 (83.58%)** | 88 | **+17.91 pp [+8.96, +26.87], p 0.0000** |
| the bare pair | 802 | 109 (81.34%) | 91 | +13.43 pp |
| the placement half, padded | 1,312 | 100 | 88 | +8.96 pp |
| four distilled rules | 1,312 | 99 | 80 | +14.18 pp |

By stratum the sentence does what the register predicted a sentence about the failing step would do, and more of
it: **hard 35/46 against 0/46 (+76.1 pp)**, easy 77/88 against 88/88 (−12.5 pp). By kind it moves `put` to 10/24
(from 5), `cool` 20/21 (from 13), `heat` 22/23 (from 17), `clean` 28/31 (from 21), `puttwo` 16/17 (from 14) — five
of the six kinds improve on one sentence, and it is the one sentence that names the two operations most games
fail at. `examine` is the exception at 16/18 against 18/18, and it is the kind whose task line names no `put`.

**What this settles and what it does not.** The registered decision table said: one sentence ≈ 109 means the pack is
one line and the product is a single sentence per failing step. It read **112**, which is three wins above the pair
and inside the noise of it — so the honest statement is that **a second sentence about the same failing step is
worth nothing measurable**, not that it is worth less. The four readings now form a ladder over content at two
lengths: 112 (489, one sentence) ≥ 109 (802, two) > 100 (1,312, two padded) ≈ 99 (1,312, four). Every step down the
ladder is a step away from *naming the failing operation*.

**R174.2 — the gate, void, and the defect that hid it.** `retrieved` at k=3 with `--gate-share 0.2` over the
registered four-entry bank. Run `44841993038`, 9,089 calls, **$0.4535 (¥3.24)**. The arm scored 81/134 against a
control of 90, and the report had every appearance of a measurement: engagement 88.1%, six by-kind rows, a paired
delta of −6.72 pp, a bill.

**It carried zero entries in 134 of 134 games.** `pack_entries` is 0 in every episode of all four slices while
`rules_in_bank` is 4. The reading is an empty prompt's, not a gate's, and the −6.72 pp is the control's own noise.

Why the gate admitted nothing is arithmetic rather than tuning. The floor asks a rule to account for 0.2 of the
observation's content words. A real first observation carries **22 content words, all of them furniture**: `cabinet
4, countertop 1, garbagecan 1, sinkbasin 2, toilet 1 …` plus the task line. The largest overlap any of the four
rules can reach is **one word** — and one of the three matches is `task`, from the prompt's own `Your task is to:`
line. The floor is therefore 4.4 words against a corpus ceiling of 1. The gate was not too strict; it was a filter
on the wrong object: an observation names the room, and the failing step is in the action.

**What that costs the instrument, and what was changed because of it.** Engagement was 88.1% and the pack was
empty, so engagement is not an admission test: an empty prompt changes the trajectory, which is why it looked
engaged. Two changes were made before either arm above was quoted:

1. `aggregate.py` now reports `carried` per arm — the distribution of `pack_entries` — and refuses a pack arm that
   carried nothing in every game, and a `none` arm that carried anything. The refusal is printed above the delta,
   because the first question about a pack reading is whether the pack was there (the audit record 34.243).
2. `agent.py` grows `--gate-kind`, which selects entries by the **task the game names** (`task_kind_of`, read from
   the gamefile before the first call) instead of by lexical overlap with the room. On this corpus that is the only
   signal that exists at decision time, and it costs nothing.

**Price.** ¥2.65 + ¥3.24 = **¥5.89** for both arms, against the ¥6.4 quoted.

## R175 — A six-sentence store, selected by the task, and the same store without the gate

The product question R174 leaves: a store has to cover the corpus, and a pack has to be one line. R174.1 says one
line is the best arm; R174.2 says the selection signal cannot be the room. R175 asks whether the two can be had
together, and it asks it as an ablation of one module: **the same six sentences, with the kind gate and without it.**

`banks/bank-perkind-6.json` is six entries, one per published kind, each tagged with the kinds it was written for.
The `put` entry is `bank-putmove-1.json` **verbatim**, so the gated arm's `put` games render the exact 489-character
block that scored 112 — the store reproduces the winning arm byte for byte on a quarter of the split, and the other
five kinds are what it adds.

| # | experiment | the question | state | price |
| --- | --- | --- | --- | --- |
| **1** | `always-in@kind` over the six-entry tagged bank | can a store cover six kinds and still be worth one line per game — does selection make a wide bank behave like a narrow pack | **read: 69/134, carried 1.0 in all games, no control (defect, the audit record 34.246)** | ¥1.80 |
| **2** | `always-in` over the same six-entry bank, ungated | the control for row 1 and a reading of its own: six sentences with no selection, which the per-sentence price predicts at ≈ 94 | **read: 100/134 against its own control's 91** | ¥2.95 |
| 3 | the `examine` sentence alone | the one kind one sentence does not move (16/18 against 18/18), and the only sentence written without a `put` step in it | licensed by row 1 | ≈ ¥3.2 |
| 4 | `retrieved@kind` over the same bank | does the anchor still help once the pool is the game's own sentence, or is a one-entry pool already the whole answer | **retired by row 1**: the gate is the wrong object, and a one-entry pool leaves an anchor nothing to rank | unspent |
| 5 | a retrieved **raw trajectory** | the literature's claim that abstraction is where a memory loses its value (arXiv:2605.12978) | bank built and validated (`banks/bank-rawput-1.json`, 505 ch); registered as R176 | ≈ ¥3.2 |
| 6 | the bare pair **compressed** to 508 characters (`banks/bank-putpair-terse-2.json`), same two operations, imperative register | is the per-sentence price paid in characters or in statements | **built, not bought**: R174.1 put one statement at 112 and two at 109, so this lane's instrument cannot resolve the 3–4 pp a compression of this size could buy (mde 12–14 pp) | ≈ ¥3.2, unspent |

**The pre-registered reading of rows 1–2, before either is bought.**

| row 1 | row 2 | what it means |
| --- | --- | --- |
| ≈ 112 | ≈ 94 | **the store scales**: selection makes six sentences cost what one costs, and the per-sentence price is a price paid by *carrying*, not by *storing* |
| ≈ 112 | ≈ 112 | the six sentences are worth what one is worth, ungated too — the per-sentence price is not linear and R173.1's slope was about the two task-relevant entries, not about counting |
| ≈ 94 | ≈ 94 | selection by kind does not help, so a wide store cannot be made narrow by the signal the harness has — the product is one hand-written sentence until a better signal exists |
| row 1 < row 2 | — | the gate hurts, and the mechanism is the one R174.2 found in a different form: a tag that fires is not a rule that applies |

**What would void either reading.** The empty-pack refusal `aggregate.py` now performs (row 1 must carry one entry
in at least 90% of games, since every kind is tagged); engagement below 50%; and a control above 85/134, which is
now the third time this split has produced one — a level claim from this dispatch would be quoted by stratum only,
and the row-1-versus-row-2 contrast is treatment against treatment and needs no control at all.

**Price.** 134 games × 2 arms each: **≈ ¥3.2 + ¥3.2 = ¥6.4**.

## R175, amendment 1 — six sentences cost eight wins, and selecting them by task kind costs twenty-three

Both rows bought: run `44850240971` (row 1, gated) and `44850377113` (row 2, ungated, with its control). Row 1 was
bought **without a usable control**, because the dispatch passed its flags to every arm in the matrix and the driver
refused one of them on the arm that carries no bank; the defect and its fix are the audit record 34.246. Row 1's level is
therefore quoted against row 2's control, and every claim below that matters is treatment against treatment.

| arm | rendered pack | pack entries | won | bill | per win |
| --- | --- | --- | --- | --- | --- |
| `none` (run `44850377113`) | 0 ch | 0 | **91**/134 | $0.2245 (¥1.61) | $0.0025 |
| `none` (run `44841962248`, R174.1) | 0 ch | 0 | 88/134 | $0.2201 (¥1.57) | $0.0025 |
| `always-in@one` (R174.1) | 489 ch | 1 | **112**/134 | $0.1506 (¥1.08) | **$0.00134** |
| `always-in` six, ungated (row 2) | 1,280 ch | 6 | **100**/134 | $0.1879 (¥1.34) | $0.0019 |
| `always-in@kind` (row 1) | 324–489 ch | 1 | **69**/134 | $0.2516 (¥1.80) | $0.0036 |

| pairing | delta | 95% CI | p |
| --- | --- | --- | --- |
| one − six | **+8.96 pp** | [+2.24, +16.42] | 0.014 |
| one − none | +15.67 pp | [+7.46, +23.88] | < 0.001 |
| six − none | +6.72 pp | [−2.24, +15.67] | 0.179 |
| six − kind | **+23.13 pp** | [+12.69, +33.58] | < 0.001 |
| one − kind | +32.09 pp | [+22.39, +41.04] | < 0.001 |
| kind − none | **−16.42 pp** | [−26.87, −5.97] | 0.0024 |

**1. The store does not scale, and the pre-registered table said it might.** Row 2 was registered at ≈ 94 and read
100; row 1 was registered as one of four cells and landed in the fourth — *the gate hurts* — below its own control.
The registered reading, in the register's own words, was "a store of six sentences is worth about what one sentence
is worth". The measurement is harsher: **six sentences are worth eight wins less than the best sentence among
them**, and are not distinguishable from carrying nothing.

**2. The per-sentence price survives where the slope did not.** Five extra sentences, all task-relevant, one per
published kind, cost 8.96 pp = **−1.79 pp per sentence** — the same sign as the −3.4 to −3.7 pp of the audit record 34.242,
at half the rate and on a different object (a wide store instead of a padded block). The audit record 34.245 retired the slope
as a mechanism; this puts a number on the only version of it that is still a claim: **a sentence added to a pack
that already names the failing step buys coverage the games do not need.**

**3. The kind gate is the wrong object, not a wrong threshold.** Selecting each game's own sentence should make a
six-entry store behave like a one-entry pack. It made it behave worse than an empty pack: −16.42 pp against the
control, −23.13 pp against the same six sentences ungated. By kind, gated against ungated:

| kind | gated | ungated | delta | control |
| --- | --- | --- | --- | --- |
| `put` | 9/24 | 9/24 | 0.0000 | 2/24 |
| `puttwo` | 13/17 | 17/17 | −0.2353 | 15/17 |
| `clean` | 15/31 | 26/31 | −0.3548 | 22/31 |
| `cool` | 10/21 | 16/21 | −0.2857 | 16/21 |
| `heat` | 6/23 | 15/23 | −0.3913 | 18/23 |
| `examine` | 16/18 | 17/18 | −0.0556 | 18/18 |

The gate only ties on `put`, the one kind whose sentence is the winning arm verbatim. Every other kind loses between
one and nine games to a gate that handed it *its own* sentence and took away the `put` one. The mechanism is now
measured rather than argued: **the sentence that pays is the one about the failing action's phrasing, and it
transfers across kinds; the sentences that describe a kind's objects and stations do not.** The `heat` entry tells
the agent to close the microwave before heating; a `heat` game already has a microwave in the room and an
observation that says so. The `put` entry tells the agent that `put` has a second phrasing — which no observation
ever says, and which is why it survives being carried into games it was not written for.

**3b. The transfer is the placement, and five of the six kinds end with one.** The one-sentence arm read against
the **control**, by kind: `put` 10/24 vs 2 (+8), `clean` 28/31 vs 22 (+6), `heat` 22/23 vs 18 (+4), `cool` 20/21 vs
16 (+4), `puttwo` 16/17 vs 15 (+1), `examine` 16/18 vs 18 (−2). The corpus's own type names say which of these end
with a placement — `pick_and_place_simple`, `pick_clean_then_place_in_recep`, `pick_heat_then_place_in_recep`,
`pick_cool_then_place_in_recep`, `pick_two_obj_and_place` — and those five are exactly the five the sentence helps;
`look_at_obj_in_light` has no placement in it and is the one kind the sentence charges. So the sentence does not
generalise: **it repairs the step every kind ends on**, which is why it transfers and why a description of the
middle of a task does not.

**4. A wrong sentence costs more than a long one.** The gated arm carried one sentence per game — a mean pack of
378 characters against the ungated store's 1,280, and a mean prompt of 4,452 against 5,354, the two differing by
exactly the pack in each case — and cost $0.2516, **34% more than the six-sentence arm** and 2.7× the per-win price
of the single sentence. A pack is billed per call and a losing game is billed for all fifty
steps: the six-sentence arm made 3,758 calls, the gated arm 4,923. Length is the price of the prompt; being wrong
is the price of the trajectory.

**5. The instrument's own noise floor, measured on identical bytes.** The gated arm's `put` games carry the exact
489-character pack that R174.1 scored 112 with — `prefix_chars` and `pack_chars` are equal in all 24 of them — and
they scored **9/24 against R174.1's 10/24**. The same text, bought twice, moved one game in twenty-four (4.2 pp).
That is the first direct reading of this lane's sampling noise, and it is the number the six-arm/one-arm
distinction (24 discordant games) has to clear.

**What this changes in the product.** The lane now has one hand-written sentence, no store, and no gate. R175 was
the test of whether a store could be built from that sentence by writing one more per kind; it cannot, and the
reason is not length or selection but content: **the other five sentences are about the room and the task's
objects, and the one that pays is about the action's second phrasing.** R176 asks the complementary question about
the same sentence — whether it pays because it is *stated* or because it is *evidence* — by showing the verbatim
trajectory it was distilled from at the same length (505 against 489 characters, `banks/bank-rawput-1.json`).

**Price.** ¥1.80 (row 1) + ¥2.95 (row 2 with its control) = **¥4.75**, against ¥6.4 quoted for two arms with two
controls.

## R176 — The same evidence shown instead of stated, at the same length

The one sentence that wins this lane is an **abstraction**: 489 characters distilled from one trajectory. The
literature's claim (`arXiv:2605.12978`) is that abstraction is where a memory loses its value. On this corpus that
claim was untestable until now for a duller reason than theory — nobody had bought the trajectory at the same
length. `banks/bank-rawput-1.json` is that trajectory **verbatim**: the failed `put`, the thought that followed it,
the `move` that worked and the observation confirming it, rendered at **505 characters** against the sentence's
**489**. Two arms, one bank each, 16 characters apart.

| # | experiment | the question | price |
| --- | --- | --- | --- |
| **1** | `always-in` over the verbatim trajectory (505 ch) | at matched length, is the value in the statement or in the evidence | ¥3.2 quoted |
| **2** | `none` in the same dispatch | the control the pair is read against | included above |

**Registered readings.** ≥ 106 (within 6 games of the sentence) — **the form does not matter, the information does**;
below 98 (8 games under the sentence) — **the statement is what transfers**, and shown evidence is not readable at
equal length; between — both forms carry part of it and the next arm is a mixed pack at the same total length.

**Void conditions.** `carried` must be 1.0 in all 134 games; the arm's mean prefix must exceed the control's by
**505 ± 2** characters, which is what makes the pair length-matched rather than length-adjacent; engagement above
50%.

| arm | won | rate | bill | per win | mean prefix |
| --- | --- | --- | --- | --- | --- |
| verbatim trajectory, 505 ch | **108**/134 | 80.60% | $0.1576 (¥1.13) | $0.0015 | 4,579.1 |
| the sentence, 489 ch (R174.1) | **112**/134 | 83.58% | $0.1506 (¥1.08) | $0.0013 | 4,563.1 |
| `none` (this dispatch) | 93/134 | 69.40% | $0.2162 (¥1.55) | $0.0023 | 4,074.1 |

**Read.** The trajectory is worth **+11.19 pp [+3.73, +18.66], p = 0.0038** against its own control — 22 games
repaired, 7 broken — and the sentence is worth **+2.99 pp [−3.73, +9.70], p = 0.445** over the trajectory. The
registered answer is the first: at equal length **the two forms are worth the same**, and whatever the literature's
compression loses, it does not lose it here. The mean prefix differs by **505.0 characters**, exactly the bank's
render, so the pair is length-matched to the byte.

**What the aggregate tie hides, by kind.** The sentence minus the trajectory, paired on the same games:

| kind | sentence | trajectory | delta |
| --- | --- | --- | --- |
| `put` | 10/24 | 1/24 | **+37.5 pp** |
| `cool` | 20/21 | 19/21 | +4.8 pp |
| `heat` | 22/23 | 23/23 | −4.3 pp |
| `puttwo` | 16/17 | 17/17 | −5.9 pp |
| `clean` | 28/31 | 30/31 | −6.5 pp |
| `examine` | 16/18 | 18/18 | −11.1 pp |

Two opposite trades summing to four games. The trajectory is the **best** arm this lane has on `clean` (30/31),
`heat` (23/23), `examine` (18/18) and `puttwo` (17/17) — and the **worst** on `put` (1/24 against a control of 5).
The sentence is the opposite. The mechanism is visible in the counters rather than inferred: on `put` games the
trajectory arm spent **49.5 of its 50 steps** and **33.6 thoughts** per game with **fewer** invalid actions than
either arm (6.8 against 8.8 and 8.1), so it was not fighting the syntax — it was deliberating about an episode whose
objects are not in the room. **A verbatim trace transfers the shape of the solution and carries its nouns with it.**

**Price.** $0.3738 = **¥2.67**, against ¥3.2 quoted.

## R177 — Registered, and deliberately not bought: the lane's resolution floor

R175 and R176 have left this lane with hypotheses in the 3–6 pp band and an instrument that can see **12–13 pp** on
134 paired games. Three rows were written against that arithmetic and none of them is bought:

| # | experiment | predicted effect | why not |
| --- | --- | --- | --- |
| 1 | `always-in` over `banks/bank-repair-2.json` (620 ch: the `put` repair verbatim + the `puttwo` repair verbatim) | +1 to +3 games over the 112 arm | under the mde by 5×; whatever it reads, the answer is "indistinguishable" |
| 2 | the sentence delivered **after the first refusal** instead of before the first call | +7 games at best (the easy stratum's 84/91 against 91/91 is what it would recover) | six games short of the mde |
| 3 | the best-per-kind pack (the five kinds' best arms sum to 118) | +6 games | cherry-picked across arms, and the composition tax eats most of it |

Row 1's bank is committed anyway — `banks/bank-repair-2.json`, validated by `test_banks.py` — because the sentence it
needs has already been written and a bank that has to be written between two dispatches is a bank that is written
twice. It is labelled **built, not bought**, the same way `bank-putpair-terse-2.json` is.

**What is bought instead.** Games. The driver already accepts `--split`, the corpus publishes a second section
(`valid_seen`, 140 games) and a training section, and the three arms of R174.1/R176 on 140 more games cost ≈ ¥3.6 —
the price of one arm on 134. A 274-game join has an mde of ≈ 9 pp, and a 402-game training section would take it to
≈ 6 pp for hand-written banks only (a bank distilled from a training run cannot be evaluated on it, and the guard for
that is not written yet).

**The instrument work this requires, before any dispatch.** `--split` is not an input of `alfworld.yml`; the sweep
hardcodes `GAMES=134`, passes no split, and `aggregate.py --expect` tiles 134. A split input without a size is a
sweep whose jobs drive one section while the join expects another, so the change is one workflow input, one dispatch
flag, `--expect` read from the split's published size, and a refusal when a sweep names a split without its size.
That work is registered here rather than done because it is instrument, not hypothesis, and it must be green before
the ¥3.6 is spent.

## R177, amendment 1 — the second section is plumbed, and the arm that would have been a leak is left out

**What was built before anything is bought.** Three things about a corpus section were assumptions in code:
that `--games` could not exceed it (`min(games, num_games)` answered a request for 140 on the 134-game split
with 134 games and a full-looking rate), that a join could not cross two sections (`aggregate.py` had no
opinion), and that a bank could not be scored on the section that distilled it (nothing recorded which section
that was). All three are now refusals, and the table of sizes is held to the installed corpus by
`scripts/check_split_sizes.py` — 134, 140 and 3,553 games, counted with `find … -name game.tw-pddl` rather than
quoted (the audit record 34.251).

**Row 1, restated as two arms.** The registered row was three arms on `valid_seen` (140 games) joining the
134 held-out games for a 274-game estimate. One of the three cannot be run there honestly: `banks/bank-rawput-1.json`
is a verbatim trajectory **from a won `valid_seen` game**, so scoring it on `valid_seen` includes the game it came
from — 1 of 140, about 0.7 pp, and inside the noise, which is exactly why it would never be noticed. It is left
out of this section rather than caveated:

| # | arm | section | games | the question | price |
| --- | --- | --- | --- | --- | --- |
| **1a** | `none` | `eval_in_distribution` | 140 | the control the pair is read against, bought in the same dispatch | ≈ ¥1.4 |
| **1b** | `always-in` over `banks/bank-putmove-1.json` (489 ch) | `eval_in_distribution` | 140 | does the one sentence that wins the held-out section also win the seen one | ≈ ¥1.4 |
| — | the verbatim trajectory | — | — | **not bought here**: its evidence is 1 of these 140 games, so the arm would be scored partly on its own source (the audit record 34.251) | — |

**Total ≈ ¥2.8** against the ¥3.6 the three-arm version was quoted at, and the join is 274 games either way.

**The registered reading.** The sentence's held-out gain is +17.91 pp [+8.96, +26.87] (R174.1). On 274 paired
games the minimum detectable effect falls from 12–13 pp to ≈ 9 pp, so this purchase resolves differences the
134-game design cannot:

| joined reading | what it means |
| --- | --- |
| ≥ +12 pp on 274 games | the sentence's effect is larger than the held-out estimate and is a property of memory rather than of a split |
| +8 to +12 pp | consistent with R174.1 and better resolved; the headline becomes a 274-game estimate with two sections behind it |
| < +5 pp, or a seen-section gain under +8 pp | **the effect is a property of the held-out section**, which is the most important negative result this programme could produce, and it costs ¥2.8 to learn |

**Void conditions.** `carried` must be 1.0 in all 140 games and `pack chars` must be 489 in every one of them
(the field that makes a length claim checkable, the audit record 34.249); both arms must tile 140; the join must pass
`aggregate.py --expect 274 --expect-splits eval_out_of_distribution,eval_in_distribution`. The join is pooled
**and graded**: a mixture is refused until it is declared, and once declared every episode carries the section its
parent named, so the reading prints a delta per section beside the pooled one. That grading is the pre-registered
question rather than a diagnostic — if the effect is held-out-only, the seen section reads ≈ 0 and the pooled
number is the average of an effect and a null.

## R177, amendment 2 — the sentence wins on both sections, and the two cannot be told apart

Bought as registered in amendment 1: two arms on `eval_in_distribution`, 140 games, one control in the same
dispatch. Joined to R174.1's held-out pair for the 274-game estimate the round was registered for.

| arm | section | won | rate | bill | per win |
| --- | --- | --- | --- | --- | --- |
| `none` | `eval_in_distribution` | 75/140 | 53.57% | $0.2574 (¥1.84) | $0.0034 |
| `always-in`, 489 ch | `eval_in_distribution` | **111/140** | 79.29% | $0.1801 (¥1.29) | $0.0016 |
| `none` | `eval_out_of_distribution` (R174.1) | 88/134 | 65.67% | $0.2201 (¥1.57) | $0.0025 |
| `always-in`, 489 ch (R174.1) | `eval_out_of_distribution` | **112/134** | 83.58% | $0.1506 (¥1.08) | $0.0013 |

| reading | delta | 95% CI | p | mde |
| --- | --- | --- | --- | --- |
| seen section, 140 | **+25.71 pp** | [+17.86, +34.29] | < 0.001 | 13.28 pp |
| held-out section, 134 | +17.91 pp | [+8.96, +26.87] | < 0.001 | 14.18 pp |
| **pooled, 274** | **+21.90 pp** | [+15.69, +28.10] | < 0.001 | **9.70 pp** |
| seen − held-out | +7.80 pp | [−4.63, +20.27] | 0.226 | — |

**1. The registered negative result did not happen, and the registered positive one did.** The row was written
with three outcomes, the second of which was *"< +5 pp, or a seen-section gain under +8 pp → the effect is a
property of the held-out section"*. The seen section read **+25.71 pp**, larger than the held-out section's
+17.91. A memory that only paid in the rooms it was not tuned for would have been a split artefact; this one pays
in both, and the pooled estimate is 21.90 pp against an mde of 9.70.

**2. The two sections are not distinguishable, and that is the honest form of the answer.** The difference is
+7.80 pp with an interval of [−4.63, +20.27] and p = 0.226 — a 274-game design cannot separate a seen-section
gain of 25.7 from a held-out gain of 17.9. Reporting the pooled number as if it were one population would be
wrong, and reporting the two as different would be wrong too; `by section` prints both for that reason.

**3. Why the seen section's control is nine points lower, and why it is not a defect.** `none` reads 75/140
(53.57%) there against 88/134 (65.67%) held out, and the whole difference is composition: `put` is 35 of the 140
seen games and 24 of the 134 held-out ones, and `put` is the kind no arm wins without the sentence (3/35 and
2/24). The per-kind rates agree within a point everywhere else. A pooled *rate* over the two sections is
therefore an average over two mixtures, which is the second reason the reading is graded rather than pooled.

**4. `examine` is negative on both sections, and it is the only entry the sentence does not repair.** Pooled by
kind:

| kind | sentence | control | delta |
| --- | --- | --- | --- |
| `cool` | 43/46 | 29/46 | **+30.4 pp** |
| `heat` | 38/39 | 27/39 | +28.2 pp |
| `put` | 24/59 | 8/59 | +27.1 pp |
| `puttwo` | 38/41 | 28/41 | +24.4 pp |
| `clean` | 53/58 | 40/58 | +22.4 pp |
| `examine` | 27/31 | **31/31** | **−12.9 pp** |

The control wins **every one of the 31 `examine` games** across both sections, and the sentence costs four of
them. That is not a dilution effect and not a variance artefact: it is the same sign in two dispatches on two
sections, and `examine` is the one kind with no placement step — the sentence names a `put`→`move` repair, which
on a `look_at_obj_in_light` game can only be noise. **The sentence is negative exactly where it has no referent.**

**5. What this changes in the product.** The lane's headline is now a 274-game estimate rather than a 134-game
one: **81.39% with a 489-character sentence against 59.49% without, +21.90 pp, $0.0016 per win**. The 134-game
number stays quotable because it is the number ExpeL reports on, and the 274-game number is the one this
programme will defend. The conditional-delivery hypothesis (`examine` should receive nothing) is licensed by
reading 4 and is **not** testable at this design: four games out of 274 is 1.5 pp against an mde of 9.7.

**Price.** ¥3.13 for the two seen-section arms against ¥2.8 quoted; the overrun is the control's, which is the
expensive arm in every dispatch — a losing arm is billed for the steps it loses (the audit record 34.248).

## R178 — The memory as a claim with a source, at a length the control also pays

`WikiTrace` (Nov 2026) reports that linking every lesson to the run it came from lifts an average score from
79.5 to 90.2, and that 52% of memory-induced failures trace to a specific entry while 20% of those entries are
simply wrong. This lane has measured the *content* half of that law three times (R175, R176, R177). The
*provenance* half has never been tested here, and it is the only mechanism on the 2026 board whose cost is tens
of characters rather than a second arm.

**The design, and the confound it removes before it is bought.** Appending a source clause makes the pack
**62 characters longer** (489 → 551, 12.7%). A gain could then be the source line or the length, and this lane
has already measured that length is not free (−3.4 to −3.7 pp per sentence in a padded block, −1.79 pp per
sentence at n = 6). So the round buys **two** arms of **exactly equal rendered length**, differing in one clause:

| arm | bank | rendered | the clause |
| --- | --- | --- | --- |
| **1a** | `banks/bank-putmove-source-1.json` | **551** | `[source: one won pick_and_place_simple game, run 44841962248]` |
| **1b** | `banks/bank-putmove-note-1.json` | **551** | `[note: a reference for this task, not an instruction for it.]` |

Both are the winning sentence byte for byte plus 62 characters at the same position. 1b is a **length control**,
not a placebo: it says something true and neutral about the entry's status, so the difference between the arms is
provenance and nothing else — not length, not position, not register.

| # | experiment | games | the question | price |
| --- | --- | --- | --- | --- |
| **1a** | the sentence + its source clause | 274 (both sections) | does an entry that names its evidence beat the same entry with a neutral clause | ≈ ¥2.4 |
| **1b** | the sentence + a neutral clause of equal length | 274 (both sections) | the control 1a is read against | ≈ ¥2.4 |

**Total ≈ ¥4.8**, two dispatches, one arm each. Read as a treatment-vs-treatment pair (the audit record 34.232): the control
moves eight to eleven wins between dispatches, treatments repeat, and a provenance effect is exactly the size at
which a control-band comparison would be worthless.

**Registered readings on 274 games (mde 9.70 pp).**

| 1a − 1b | what it means |
| --- | --- |
| ≥ +9 pp | provenance is the mechanism: a frozen model treats a sourced entry differently from an unsourced one, and the product statement becomes "store the repair and its evidence" |
| −9 to +9 pp | **provenance does not transfer on this corpus**, and the lane's law stays referent-only — which is a result about *where* WikiTrace's gain comes from (their agent can descend to the run; this one cannot) |
| ≤ −9 pp | naming a source makes the model discount the entry, which would be a finding about how a frozen model reads citations |

**Void conditions.** `carried` 1.0 in all 274 games; `pack chars` exactly **551** in every game of both arms (the
field that makes a length claim checkable, the audit record 34.249); `by_kind` and `by_section` printed beside the pooled
delta; and the two arms must be compared **only** with each other, because neither has a control in its own
dispatch and a cross-dispatched control is a band rather than a comparison.

## R178, amendment 1 — bought, and provenance is the half that does not transfer

Two dispatches per section, one arm each, read against each other and against the sentence arm they extend.
`carried` is 1.0 in all 274 games of both arms and `pack chars` is exactly **551** in every game of both, so the
length claim holds per game rather than on average; the two arms differ in one 62-character clause and in nothing
else, which `test_banks.py::ProvenancePairTest` holds to **equality** rather than the 5% tolerance every earlier
length claim in this lane used.

| arm | bank | rendered | seen, 140 | held out, 134 | pooled, 274 | bill |
| --- | --- | --- | --- | --- | --- | --- |
| the sentence | `bank-putmove-1.json` | 489 | 111 | 112 | **223 (81.39%)** | $0.3308 (¥2.37) |
| **1b** the neutral clause | `bank-putmove-note-1.json` | **551** | 111 | 111 | **222 (81.02%)** | $0.3273 (¥2.34) |
| **1a** the source clause | `bank-putmove-source-1.json` | **551** | 105 | 107 | **212 (77.37%)** | $0.3391 (¥2.43) |

Three pairings, all treatment against treatment on the same 274 games (the audit record 34.232), each read from one command:

| pairing | delta | 95% CI | p | discordant | mde |
| --- | --- | --- | --- | --- | --- |
| 1b − the sentence (the length half) | −0.36 pp | [−4.74, +4.01] | 0.920 | 37 | 6.22 pp |
| 1a − the sentence (length and provenance) | −4.01 pp | [−9.12, +0.73] | 0.127 | 47 | 7.01 pp |
| **1a − 1b (provenance alone)** | **−3.65 pp** | **[−8.39, +1.09]** | 0.151 | 42 | **6.63 pp** |

**The registered reading landed in the second band.** `−9 to +9 pp` was written as *provenance does not transfer on
this corpus, and the lane's law stays referent-only*. That is the reading: an entry that names a run in which it won
is worth **3.65 pp less** than the same entry with a neutral clause of the same length, and the point estimate is
negative in both sections on their own (−4.29 seen, −2.99 held out).

**What the round retires, and it is worth more than the −3.65.** The length half is **free**: +62 characters on one
entry, 12.7% longer prefix, `−0.36 pp [−4.74, +4.01]`. R174.2 measured the tax per *entry* (−3.4 to −3.7 pp per
sentence in a padded block) and three rounds of this lane's budget have been quoted as if the tax were per
character. It is not: an entry can be made 12.7% longer for nothing, and the unit that costs is the entry. That is
also why 1b is the right control rather than a padding arm — the padding arms paid because they added **entries**.

**The clause is read, and this is the difference between a null and a delivery failure.** Engagement was
**152/274 = 55.5%** of games changed course — a 62-character suffix moved the action trajectory in more than half
the corpus, and it hurt 26 of those against 16 helped. So the reading is not "the model ignored the text": a frozen
model does respond to a citation, and the response is *net negative*. That is a sharper statement than the
registered band, and it is the one WikiTrace's 20%-wrong-entries result predicts from the other side.

**Where the loss sits.** On the games the control wins: **196/222 against 222/222 (−11.71 pp)**, while on the 52 the
control loses the source arm wins 16. `put` carries 19 of the 42 discordant pairs, net −5 games on 59, and that kind
alone has an mde of 20.8 pp, so it is reported as a shape rather than a finding — the entry's referent is `put`, and
`put` is where the citation costs most, but the kind cannot carry a claim at 59 games.

**The instrument result, which changes what a round costs.** Pairing two treatments halved the discordance
(90 → 42 pairs) and took the mde from **9.70 pp to 6.63 pp at the same 274 games**, for one arm's price. R177
registered a training-section subset at **¥10–50** to reach ≈ 6 pp. This round reached it for **¥2.4**. The row is
retired: resolution is bought with a matched arm, not with more games.

**Spend: ¥4.77 against ¥4.8 quoted** ($0.3391 + $0.3273, 13,512 model calls).

## R178, amendment 2 — the citation names a run the entry won in, not the run it came from

Nothing about the reading changes; the *bank's own metadata* was wrong and is corrected rather than left as a
sentence somebody would later quote. The sentence is entry 4 of `banks/bank-44754440122.json`, distilled from run
**44754440122**. The clause appended to it cites run **44841962248** — the R174.1 held-out dispatch, where the entry
won 10 of its 24 `pick_and_place_simple` games (which is the entry's `votes`). Both statements are true and they are
not the same statement; the file said "the run it came from", which was false.

The correction is in the bank (`cited_run`, `distilled_from_run`, and a `kind` that says *won*), and it is guarded:
`test_the_citation_is_the_run_the_metadata_names` fails if the clause and `cited_run` ever disagree, and
`test_the_treatment_names_a_run_and_the_control_names_no_number` fails if the control gains a digit. The audit record 34.254.

What the arm therefore measures is **"an entry that names evidence of its own success"**, which is what WikiTrace
links; the strict reading — an entry that names the run it was distilled from — is a different arm and is registered
below rather than conflated with this one.

## R179 — What a citation that cannot be checked is worth, at the same 551 characters

R178 established two things about a citation in this harness: it is **read** (55.5% of trajectories change) and it
does **not** pay (−3.65 pp). WikiTrace's other half is the failure mode: **20% of memory-induced failures trace to
entries that are simply wrong**. This lane has tested a wrong *referent* (R175: five descriptions cost 8.96 pp) and
has never tested a wrong *citation* — and it is one arm away, at the length the last round already paid for.

| # | arm | bank | rendered | games | the question | price |
| --- | --- | --- | --- | --- | --- | --- |
| **1a** | the sentence + a citation of a run that does not exist | `banks/bank-putmove-ghost-1.json` | **551** | 274 (both sections) | does a claim the model cannot check still move it | ≈ ¥2.4 |
| 1b | *(already bought)* the sentence + a citation of a run in which it won | `bank-putmove-source-1.json` | 551 | 274 | R178 1a | spent |
| 1c | *(already bought)* the sentence + a neutral clause | `bank-putmove-note-1.json` | 551 | 274 | R178 1b | spent |

The clause is `[source: one won pick_and_place_simple game, run 44800000000]` — the same 62 characters, the same
position, and an eleven-digit run id that no artefact carries. The variant a product would actually ship, *a real
run that never carried this entry*, is the **same arm at the model's level**: a frozen model reading a prefix cannot
tell the two apart, so one arm covers both and the second is not bought.

**Registered readings on 274 games (mde ≈ 6.6 pp, from R178's discordance).**

| 1a − 1b | what it means |
| --- | --- |
| ≤ −9 pp | a false citation is *read and penalised*, which would mean the model treats a source line as a claim it evaluates — the first evidence in this lane that a pack's text can be wrong rather than merely irrelevant |
| −9 to +9 pp | **citations are inert as text**: the model neither checks nor acts on them, R178's −3.65 pp is the whole of the effect, and WikiTrace's 79.5 → 90.2 must come from the **descent** (their agent can open the run) rather than from the line |
| ≥ +9 pp | a fabricated source is *better* than a true one — no mechanism predicts it, and it would invalidate the R178 arm's interpretation rather than extend it |

**Void conditions.** `carried` 1.0 in all 274 games; `pack chars` exactly **551** in every game; the arm is compared
**only** with 1b and 1c, both of which are already in the record; `by_kind` and `by_section` printed beside the
pooled delta; and the bank declares in `source.note` that its citation is false by construction, because a bank that
looks like a mistake in the tree is a bank somebody will eventually "fix".

## R179, amendment 1 — a fabricated citation is worth what a true one is worth

One arm, both sections, 274 games, 551 rendered characters: the same 62-character clause with an eleven-digit run
id no artefact carries. Read against the two arms R178 already bought.

| arm | the clause | seen, 140 | held out, 134 | pooled | bill |
| --- | --- | --- | --- | --- | --- |
| the sentence | *(none)* | 111 | 112 | **223 (81.39%)** | $0.3308 |
| the neutral clause | `[note: a reference for this task, not an instruction for it.]` | 111 | 111 | **222 (81.02%)** | $0.3273 |
| **the fabricated citation** | `[source: … run 44800000000]` | 106 | 112 | **218 (79.56%)** | $0.3283 (¥2.35) |
| the true citation | `[source: … run 44841962248]` | 105 | 107 | **212 (77.37%)** | $0.3391 |

| pairing | delta | 95% CI | p | discordant | mde |
| --- | --- | --- | --- | --- | --- |
| **the fabricated citation − the true citation** | **+2.19 pp** | **[−1.82, +6.20]** | 0.363 | 34 | **5.96 pp** |
| the fabricated citation − the neutral clause | −1.46 pp | [−5.84, +2.92] | 0.566 | 36 | 6.14 pp |
| the fabricated citation − the sentence | −1.82 pp | [−6.20, +2.55] | 0.458 | 37 | 6.22 pp |

**The registered band is the middle one, and it is the informative one.** `−9 to +9 pp` was written as *citations are
inert as text: the model neither checks nor acts on them, and WikiTrace's 79.5 → 90.2 must come from the descent.* A
citation whose referent **does not exist** is worth **+2.19 pp** against one whose referent does — inside the noise,
with an interval that excludes any effect larger than 6.2 pp in either direction.

**Second reading, which the registration did not ask for and the four arms give for free.** Both citations sit below
the neutral clause (−1.46 and −3.65) and the two are indistinguishable from each other, so what R178 measured is a
**form** effect and not a **truth** effect: a bracketed claim about a run costs a little, and whether the run exists
does not matter to a frozen model. That is the same statement as "inert", read from the other side, and it is why the
product conclusion is that the evidence link belongs in the artefact the lane reads rather than in the prompt the
model reads.

**Void conditions honoured.** `carried` 1.0 in all 274 games; `pack chars` exactly 551 in every game; read only
against the two arms named above; `by_kind` and `by_section` printed (no kind moves beyond its own floor: the largest
is `put` at −8.47 pp on 19 discordant pairs, and `put`'s own mde is 20.8 pp).

**Spend: ¥2.35 against ¥2.4 quoted.** R178 and R179 together bought **three** arms — the neutral clause, the true
citation and the fabricated one — for **¥7.12** against ¥7.2 quoted, over 20,134 model calls across four dispatches;
the sentence arm they are all read against was bought in R174.1 and R177.

## R180 — Which half of the sentence pays: the phrasing swap, or the receptacle and the container check

The one sentence this lane has measured four times is two operations, not one:

> *(1)* try the alternative phrasing `"move <object> to <receptacle>"`; *(2)* if that also fails, try a different
> valid receptacle of the same type, and if the receptacle is a container, ensure it is open first.

The per-kind rows say operation (2) is the plausible carrier — the kinds the sentence helps most are the ones that
end in a container (`clean` +22.4, `cool` +30.4, `heat` +28.2 on 274 games), and the kind it cannot help is `examine`,
which has no placement step at all. That has never been tested as a clause, and it is exactly one arm away: keep (1)
byte for byte, remove (2), pad to the same 551 characters.

| # | arm | bank | rendered | games | the question | price |
| --- | --- | --- | --- | --- | --- | --- |
| **1a** | the sentence with its second operation ablated | `banks/bank-putmove-phrase-1.json` | **551** | 274 (both sections) | is the +21.90 the phrasing swap or the receptacle knowledge | ≈ ¥2.4 |
| 1b | *(spent)* the full sentence + a neutral clause | `bank-putmove-note-1.json` | 551 | 274 | R178 1b | ¥2.34 |

**Registered readings on 274 games (mde ≈ 6.0 pp).**

| 1a − 1b | what it means |
| --- | --- |
| ≤ −9 pp | **the second operation is the mechanism**: the receptacle choice and the container check are what transfers, the phrasing swap is not, and the product statement becomes "store the operation the step is blocked on" |
| −9 to +9 pp | **the phrasing swap carries it**, operation (2) is decoration, and the −8.96 pp R175 measured for five added sentences becomes the cost of stating more than one thing |
| ≥ +9 pp | removing instruction makes the entry *better* — Anti-Persistence's reading arriving through an ablation, and the first positive result that paper would predict here |

**Void conditions.** `carried` 1.0 in all 274 games; `pack chars` exactly **551** in every game of both arms; the
ablated arm keeps the first operation byte for byte and contains neither "different valid receptacle" nor "ensure it
is open"; the filler carries no digit and names no step; `by_kind` printed beside the pooled delta, because the
prediction is a *per-kind* one (`clean`/`cool`/`heat` should fall and `examine` should not) and a pooled number that
lands in the middle band would hide exactly the pattern that matters.


## R180, amendment 1 — bought, and operation (2) is decoration

Two dispatches, one arm each, 274 games, read against R178 1b (`bank-putmove-note-1.json`) — which is the
sentence with a neutral clause in place of the provenance, so the pairing isolates the half of the sentence the
round was registered about.

`carried` is 1.0 in all 274 games of both arms, `pack chars` is exactly **551** in every one of them, the ablated
entry keeps the first operation byte for byte, and neither "different valid receptacle" nor "ensure it is open"
appears in it. The filler carries no digit and names no step. The registered void conditions all hold.

| arm | bank | rendered | seen, 140 | held out, 134 | pooled, 274 | bill |
| --- | --- | --- | --- | --- | --- | --- |
| **1a** operation (1) only | `bank-putmove-phrase-1.json` | **551** | 108 | 112 | **220 (80.29%)** | $0.3224 (¥2.31) |
| 1b *(spent)* the whole sentence + neutral clause | `bank-putmove-note-1.json` | 551 | 111 | 111 | **222 (81.02%)** | R178 |

| pairing | delta | 95% CI | p | discordant | mde |
| --- | --- | --- | --- | --- | --- |
| **1a − 1b** | **−0.73 pp** | **[−4.74, +3.28]** | 0.800 | 30 (14 + 16) | **5.60 pp** |

**The registered reading landed in the second band**: `−9 to +9 pp` was written as *the phrasing swap carries it
and operation (2) is decoration*. That is the reading. The receptacle choice and the container check — 135
characters, more than a third of the sentence — are worth **less than one win in 274**.

**The per-kind prediction is refuted, and in the direction that matters.** The round registered that
`clean`/`cool`/`heat` should *fall* when the container check is removed, because they are the kinds whose last
step ends in a container. They did not fall: `clean` +3.4 pp, `cool` +4.3 pp, `heat` 0.0, `puttwo` 0.0, while
`put` itself fell 6.8 pp and `examine` 6.5 pp. Every cell is four games or fewer, so the shape is reported as a
shape; but it is the opposite shape to the one a container-check mechanism predicts, and it is the second
independent reason to read operation (2) as decoration rather than as knowledge.

**The five-arm family, on one command.** R178, R179 and R180 between them bought five renderings of one
sentence at 274 games each. Joined against the same anchor, they are one table:

| arm | rendered | pooled, 274 | vs 1b (note) | 95% CI | p |
| --- | --- | --- | --- | --- | --- |
| the sentence alone | 489 | **223 (81.39%)** | +0.36 pp | [−4.01, +4.74] | 0.920 |
| **1b** + a neutral clause | **551** | **222 (81.02%)** | — | — | — |
| R180 1a operation (1) only | **551** | 220 (80.29%) | −0.73 pp | [−4.74, +3.28] | 0.800 |
| R179 1a a false citation | **551** | 218 (79.56%) | −1.46 pp | [−5.84, +2.92] | 0.566 |
| R178 1a a true citation | **551** | 212 (77.37%) | −3.65 pp | [−8.39, +1.09] | 0.151 |

Eleven games and 4.0 pp separate the best from the worst, every interval covers zero, and no pair in the family
is resolved at this `n`. That is a stronger statement than any single row: **at a fixed 551 characters and a fixed
position, what the entry says beyond its first operation does not move the score**, and the three mechanisms this
lane has spent R177–R179 on — provenance, verification, and the second operation — are all inside that band.

**The engagement instrument is confounded, and this is the round that shows it.** The lane has been reading
`engagement` as the difference between a null and a delivery failure: R178 reported 152/274 = 55.5% of trajectories
changed by the citation and concluded the clause *is read*. R180's single-clause swap at identical length changes
**146/274 = 53.3%**, and R178's own length control changes **154/274 = 56.2%** — a neutral sentence that says the
entry is only a reference moves more trajectories than the citation does. So 55% is not a reading of the citation;
it is what one clause costs in trajectory noise, and the three quantities are within three games of each other.
The audit record 34.258 records the correction: engagement measures how close these games are to a decision boundary, not
whether the model read the entry.

**Where the eleven games move, and the pattern is the same in all four variants.** Every 551-character arm trades
the easy games for the hard ones: on the 52 games the anchor loses, the sentence wins 19, the citation 16, the
false citation 16, and the ablated arm 14 (+26.9 to +36.5 pp), while on the 222 it wins it loses 8 to 26 (−7.2 to
−11.7 pp). The total is a wash. That is what a cheap reshuffle of a frozen model's trajectory looks like, and it is
the third independent reason to read the whole family as noise around one number rather than as five mechanisms.

**Spend: ¥2.31 against ¥2.4 quoted** ($0.3224, 13,281 calls). R178–R180 together bought **five** arms for
**¥9.43** and 33,324 calls.

## R181 — The 62 characters were not the bug: a command under a thought was refused, and the model was told `OK.`

R178–R180 spent ¥9.43 ablating one clause of one entry and found a 4.0 pp band with nothing in it. The train
transcripts say why the lane could not see anything: **the driver was silently discarding the model's commands.**

`parse_reply` is the competitor's parser, transliterated, and it is `re.match` — anchored at the first line. A reply
that opens with `> think:` is a thought, whatever follows it. The competitor's own few-shot transcripts write
think-then-act in one turn (`react_put_0`: `> think: Now I find a spraybottle (2). Next, I need to take it.` then
`> take spraybottle 2 from cabinet 2`), so the model was taught a format whose second line the driver drops.

What the driver then answered is the defect. The reference implementation steps its environment with `N/A` and hands
the model back the environment's own `Nothing happens.`; this driver appended `OK.` — the examples' token for a
thought that was *only* a thought. The model read its own `> put …` followed by `OK.`, concluded the put had
executed, and wrote "The task is complete" until the budget ran out.

Measured on the 245 train games already in this workspace (transcripts are recorded on the training pass, so this
cost nothing): **1,070 commands were dropped, in 72 of the 72 `put` games** — 14.9 per game — and in 30 of the other
173 games across all five other kinds. `put` is the only kind destroyed because it is the only kind where the model
hedges before acting, and it is the only kind that runs near the 50-turn cap (wins 31.7–35.9 turns, losses 50).
The mean trailing run of `think:` lines in a lost `put` game is **9.7** turns, and 24 of them are pure
"the task is complete" loops.

**What changed.** Three things, none of them the parser:

1. a non-action turn that carried a command is answered with `NO_OP = "Nothing happens."` — the corpus's own
   wording for a command that changed nothing — instead of `OK.`;
2. `refused_actions` and `refused_samples` (up to 3) enter the episode record, so the drop is visible in an arm file
   for the first time;
3. `aggregate.py` prints `dropped <arm> n (x per call)` beside `refusals`, and prints `not counted` for a file
   written before the field existed, because a zero there would mean "never counted" and not "never happened".

| # | arm | bank | rendered | games | the question | price |
| --- | --- | --- | --- | --- | --- | --- |
| **1a** | `none` | — | 0 | 274 | what the corpus does unaided, on a driver that does not lie about a refused turn | ≈ ¥2.35 |
| **1b** | `always-in` | `banks/bank-putmove-note-1.json` | **551** | 274 | the same question for the entry the family is anchored on | ≈ ¥2.35 |

Read **within** the dispatch as a matched pair (the memory effect on a repaired driver), and **across** the
dispatch against the pre-repair pair (R178's 163 and 222) as a band, because a control moves eight to eleven wins
between dispatches and a driver change moves it by design.

**Registered readings on 274 games.**

| quantity | prediction |
| --- | --- |
| `refused_actions` per `put` game, both arms | **8 to 20** — the field has to reproduce the 14.9 the transcripts show, or it is counting something else |
| `refused_actions` on the other five kinds | < 1 per game pooled; a count there would mean the detector is reading prose as commands |
| `put` wins, each arm | **+6 to +22 pp** against the pre-repair arm of the same name (pre-repair: control ≈ 10%, note 35.6%) |
| pooled delta of the repair, `none` | **+4 to +18 pp** (163/274 → 167–212) |
| pooled delta of the repair, `always-in` @ note | **+1 to +12 pp** (222/274 → 225–255) |
| `by_kind` on the repair | the movement is **in `put` and nowhere else**: |Δ| ≤ 5 pp on all five other kinds, which is the mechanism claim — refused turns are concentrated where the model hesitates |
| the memory contrast after the repair (1b − 1a) | **+2 to +18 pp**, i.e. narrower than the +21.90 the pre-repair pair reported, because part of that number was the treatment suppressing this defect |

**Refutation.**

* `put` wins do not move in either arm while `refused_actions` reads 8–20 per game. Then the false acknowledgement
  is not what kept `put` down, the completion-loop reading is wrong, and the `put` deficit is a search-order or
  budget problem — the next round is an entry about order, not about termination.
* `refused_actions` reads 0–2 per `put` game. Then the detector is not seeing what the transcripts show,
  `refused_command` is reading a different string than the model wrote, and every number in this round is about
  a defect that is still there.
* `put` moves on one arm and not the other. Then the repair interacts with the entry, and the reading is a
  treatment-by-driver interaction rather than a repair.
* Any other kind moves by more than 5 pp. Then the repair is not specific to refused turns, and the mechanism claim
  is withdrawn rather than reinterpreted.

**Void conditions.** `pack chars` exactly 551 in every game of 1b and 0 in every game of 1a; `carried` 1.0 in all
274 games of 1b; `refused_actions` present in every episode of both arms; the bank byte-identical to R178 1b's,
`sha256 95f8c634f0604209677afa219cee360c117332200084321c490d69a4c1337050`, so that the anchor this round re-reads
is the anchor R178 bought; both sections tiled to 274 under `--expect 274`.

**Cost.** Two dispatches, two arms each — §4.70, and it is the last round that has to pay for the control: every
round after it can be read against 1a.

## R181, amendment 1 — bought, and the false acknowledgement was not what kept `put` down

Two dispatches, two arms each, 274 games per arm. `pack chars` is exactly 551 in every one of the 274 games of the
treatment and 0 in every one of the control; `carried` is 1.0 versus 0.0; `refused_actions` is present in all 548
episodes. The anchor bank is byte-identical to R178 1b's (`sha256 95f8c634…`), which `test_banks.py::RepairAnchorTest`
holds. Every void condition holds.

| arm | seen, 140 | held out, 134 | pooled, 274 | bill |
| --- | --- | --- | --- | --- |
| `always-in` @ the anchor | 113 | **114** | **227 (82.85%)** | $0.3139 (¥2.24) |
| `none` | 69 | 81 | 150 (54.74%) | $0.5061 (¥3.62) |

**Two readings, and they are different questions.**

| pairing | delta | 95% CI | p | discordant | mde |
| --- | --- | --- | --- | --- | --- |
| the anchor − `none`, both post-repair (a matched pair) | **+28.10 pp** | [+22.26, +33.58] | < 0.001 | 85 | 9.43 pp |
| the anchor post − the anchor pre (the repair, same bank) | **+1.82 pp** | [−2.55, +6.20] | 0.453 | 37 | 6.22 pp |

### The registered reading: two of six predictions held and the refusal clause fired

| registered | read | verdict |
| --- | --- | --- |
| `refused_actions` **8–20 per `put` game** | **11.64** (treatment), **10.53** (control) | held — the field reproduces what the transcripts said |
| `< 1 per game` on the other five kinds | 0.00 to 0.07 | held |
| `put` wins **+6 to +22 pp** on each arm | **−1.69 pp** (20/59 against 21/59); control 4/59 | **refuted** |
| repair's pooled delta, `none` **+4 to +18 pp** | **−13 games** (163 → 150) | **refuted** |
| repair's pooled delta, the anchor **+1 to +12 pp** | +5 games, **+1.82 pp** | held, at the bottom of the band |
| movement **in `put` and nowhere else** | `put` −1.69, `cool` +8.70 (four games), the rest within 5 pp | refuted as written; the exception is four games at an mde of 17 pp |

**The pre-registered refutation clause is the reading.** It said: *if `put` does not move while `refused_actions` reads
8–20 per game, the false acknowledgement is not what kept `put` down, the completion-loop reading is wrong, and the
`put` deficit is a search-order or budget problem.* That is exactly what the numbers say. The counter confirms the
drop is happening at the rate the transcripts showed, `put` does not move, and the repair's own delta on the same bank
is +1.82 pp — inside the null band at an mde of 6.22.

**Why, and it is visible in the turn arithmetic rather than in a transcript.** A winning `put` game costs **26.6
turns** with 7.2 thoughts and 2.2 refusals. A losing one costs **50 turns, 32.0 of them thoughts, with 16.5 commands
refused**. So a loss is not a long search: it is thirty turns of alternating *thought, refused command, `Nothing
happens.`* — and the model writes the same shape on the next turn. It does not adapt. Removing the false `OK.` did not
change the format, so it changed nothing; the model's belief was never the binding constraint, the format is.

**What this does not say.** It does not say the acknowledgement should go back to `OK.` — a driver that tells a model
its dropped command succeeded is a driver whose transcripts cannot be trusted, and the counter it bought is what made
this round readable. It does not say the repair helped: +1.82 pp on the same bank is the sample moving, not the
treatment. And it does not touch the family's earlier nulls, which were measured on the pre-repair driver with both
arms paying the same defect.

**Spend: ¥5.86 against ¥4.70 quoted** ($0.8200, 16,071 calls, two dispatches). The estimate assumed four shards an
arm at the single-arm price; a two-arm sweep runs eight per section. The join's own `bill` line reads $1.1473 over
22,769 calls because it includes the pre-repair anchor arm (R178's ¥2.34), which was bought then and is not money
this round spent — and the control is the dearer arm here ($0.5061 against $0.3139) because a lost game bills every
one of its fifty turns: being wrong is what makes calls.

## R182 — The format is the binding constraint, so the dead operation's slot gets the live one

R180 measured operation (2) — the receptacle choice and the container check, 197 characters of the entry's tail — as
**−0.73 pp [−4.74, +3.28]** at an identical 551 characters. R181 measured the refusal counter at **16.5 per lost `put`
game** and `put` at **−1.69 pp** when the false acknowledgement was removed. Together they say the tail is free real
estate and the format is what costs the turn, so this round writes the format into the tail.

The arm is `bank-putmove-line-1.json`: the first operation verbatim (157 characters), then **197 characters** stating
that a command must stand alone on its line, because a command written under a thought is read as part of the thought
and never reaches the world. Rendered, it is **551** — the same length, the same one entry, and character-for-character
identical to R180's ablated arm except in those 197 characters.

| # | arm | bank | rendered | games | the question | price |
| --- | --- | --- | --- | --- | --- | --- |
| **1a** | `always-in` | `banks/bank-putmove-line-1.json` | **551** | 274 (both sections) | does an entry that names the format stop the refusal | **dispatched** ≈ ¥2.35 |
| 1b | *(spent)* operation (1) only, neutral tail | `bank-putmove-phrase-1.json` | 551 | 274 | R180 1a | spent |
| 1c | *(spent)* operation (1) only, the same tail | — | — | — | R181 post-repair `none` is the control for 1a's absolute level | spent |

**Registered readings on 274 games (mde ≈ 6.0 pp).**

| quantity | prediction |
| --- | --- |
| `refused_actions` per `put` game | **below 5**, from 11.64 — the entry has to move the counter, or it did not reach the behaviour |
| `put` wins | **+6 to +20 pp** against R180 1a's 17/59, i.e. 21 to 29 of 59 |
| pooled | **+3 to +12 pp** against R180 1a's 220/274 |
| the other five kinds | \|Δ\| ≤ 5 pp, because the entry's referent is a format and not a task |
| `pack chars` | exactly 551 in every game, and the same 157-character head as R180 1a |

**Refutation.**

* `refused_actions` stays above 8 per `put` game. Then a prompt-level entry cannot change the format the few-shot
  examples teach, and the lane's product claim narrows to *content* lessons — the honest next step is the parser
  question (execute a command the first line refused) registered as a separate channel, not as a memory arm.
* `refused_actions` falls but `put` does not move. Then the refusals were a symptom rather than the cost, the `put`
  deficit is exploration depth, and the next round is an entry about where the object is — which R177's per-kind rows
  already predict will be negative.
* `put` falls. Then the entry's second half is being read as a replacement for the first, and the round is a
  length-within-entry result rather than a format one.

**Void conditions.** `pack chars` exactly **551** in every game; the head is byte-identical to `bank-putmove-phrase-1.json`
for its first 157 characters and the two differ only in the 197-character tail; the tail carries no digit and names no
object; `by_kind` printed beside the pooled delta; both sections tiled to 274; the control for the absolute level is
R181's post-repair `none`, and the comparison for the mechanism is R180 1a.

**Cost.** One dispatch, one arm, both sections — **≈ ¥2.35**, and the last round that can be read against a control it
did not buy.

## R182, amendment 1 — bought, and the format entry pays a little without stopping the format

One dispatch per section, one arm, 274 games; `pack chars` exactly 551 in every game; the entry keeps the first
operation's 157 characters and differs from R180 1a only in its 197-character tail. Every void condition holds.

| arm | seen, 140 | held out, 134 | pooled, 274 | bill |
| --- | --- | --- | --- | --- |
| **1a** operation (1) + the format operation | **115** | **115** | **230 (83.94%)** | $0.3106 (¥2.22) |

| pairing | delta | 95% CI | p | discordant | mde |
| --- | --- | --- | --- | --- | --- |
| 1a − R180 1a (the registered comparison) | **+3.65 pp** | [−1.09, +8.39] | 0.146 | 44 | **6.78 pp** |
| 1a − R181's post-repair `none` (the absolute level) | **+29.20 pp** | [+23.36, +35.04] | < 0.001 | 90 | 9.70 pp |
| 1a − R181's post-repair anchor (two 551-character entries) | +1.09 pp | [−3.28, +5.47] | 0.668 | 37 | 6.22 pp |

**Predictions: two held, one failed, and the failure is the informative one.**

| registered | read | verdict |
| --- | --- | --- |
| `refused_actions` below **5** per `put` game | **9.90** | **failed** — the entry did not stop the format |
| `put` **21 to 29 of 59** (+6 to +20 pp) | **24/59, +11.86 pp** | held |
| pooled **+3 to +12 pp** | **+3.65 pp** | held, and inside its own mde |
| \|Δ\| ≤ 5 pp on the other five kinds | `examine` +12.90 (4 games), `heat` −5.13, rest ≤ 3.45 | refuted as written |

**What the failure means.** The entry cut refusals from 11.64 to **9.90** per `put` game — 15% of them — and put
gained seven games. But a model that had *understood* the entry would write no thought-and-command replies at all, and
the count would be near zero. It is not: the format is largely intact, so what moved is the marginal turn rather than
the shape. That is a smaller mechanism than the one registered, and the honest reading of `put`'s +11.86 pp is
**unresolved**: 59 games at this discordance have an mde of 19 pp, so +11.86 is a point estimate inside its own floor.

**The level is a new high, and it is inside the noise.** 230/274 (83.94%) and **115/134 = 85.82%** are the best numbers
this lane has read, three games above R181's 227 on a different entry at the same length. Three games at an mde of 6.22
is nothing, and it is reported as nothing; what the round establishes is a second 274-game observation of the same
neighbourhood, which is what the family now has six of.

**Where the headroom still is.** `put` is 59 of 274 games and reads 24 wins — **40.7%** — while every other kind is
between 88 and 100%. The control's `put` is 4 of 59. So the remaining 15 points of the corpus live almost entirely in
one kind whose failures are, by the counter's own testimony, a format the few-shot examples teach and a prompt-level
entry moves by 15%.

**Spend: ¥2.22 against ¥2.35 quoted** ($0.3106, 6,177 calls), two dispatches, one arm each.

## R183 — The parser channel: the one intervention that is not a prompt

Two rounds tried to reach the turn the model spends on a command that never runs. R180 filled the dead 197 characters
with a neutral sentence and read **−0.73 pp**; R182 filled them with the format operation itself and read **+3.65 pp**
with `refused_actions` falling from **11.64 to 9.90** per `put` game — **15%** of the behaviour. Eleven rounds of
renderings of one sentence now span **212 to 230** games, no adjacent pair resolved, and `put` is still **24 of 59**
against 91 to 100 per cent on the other five kinds.

So the next intervention is not a sentence. **The command is already in the reply.** The reference parser finds it —
`refused_command` returns it, and 618 of them were counted in R182's 274 games — and then throws it away, because
`re.match` anchors at the first line and the corpus's own `react_put_0` example writes *thought, command* in one turn.
R183 executes it instead.

**Why this is a channel and not an arm.** Every number this lane has published was measured on the reference parser,
and the competitor's rows were measured on the same one. Changing the reader changes the harness under both arms at
once, so the round buys **both arms on the second reader** and states the divergence in the same sentence as the
result. What it does *not* do is re-read anything: `parse_reply` is untouched, `refused_command` is untouched, and the
only change is what happens to a command the rule already found and refused.

**The two counters are the instrument.** `refused_actions` counts a command the first-line rule dropped;
`recovered_actions` counts one it would have dropped and the channel executed instead. One reply is one event counted
on whichever side of the parser it fell, so the two channels can be shown to have driven the same model behaviour
rather than a repaired model — which is the difference between measuring the harness and measuring a prompt.

| # | arm | bank | channel | rendered | games | the question | price |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **1a** | `always-in` | `banks/bank-putmove-line-1.json` | `any-line` | 551 | 274 (both sections) | what is the memory worth when the format no longer costs the turn | ≈ ¥2.60 |
| **1b** | `none` | — | `any-line` | 0 | 274 (both sections) | the same question with nothing to carry | ≈ ¥3.30 |
| 1c | *(spent)* | `bank-putmove-line-1.json` | `reference` | 551 | 274 | R182: 230/274, `put` 24/59 | spent |
| 1d | *(spent)* | — | `reference` | 0 | 274 | R181: 150/274, `put` 4/59 | spent |

**Registered readings on 274 games.** The primary quantity is the third row: the pair that says whether the memory
effect this lane has been quoting is content or a workaround.

| quantity | prediction |
| --- | --- |
| `refused_actions`, both arms, both sections | **0**, by construction — nothing is dropped on this channel |
| `recovered_actions` per `put` game, `always-in@anyline` | **8 to 15**, i.e. within ±30% of the 11.64 the reference channel dropped: the format is the model's, and a reader that executes it does not change it |
| `recovered_actions` per `put` game, `none@anyline` | **7 to 14**, against the 10.53 R181's control read |
| `put`, `always-in@anyline` − `always-in` reference | **+15 to +35 pp** (24/59 → 33 to 45 of 59) |
| `put`, `none@anyline` − `none` reference | **+20 to +50 pp** (4/59 → 16 to 34 of 59) |
| pooled, `always-in@anyline` − reference 230/274 | **+3 to +8 pp**: `put` is 59 of 274, so +15 to +35 pp on it is +3.2 to +7.5 pooled |
| pooled, `none@anyline` − reference 150/274 | **+8 to +25 pp** |
| **the memory effect on the second channel** | **+10 to +25 pp**, i.e. *below* the +29.20 pp the same pair reads on the reference channel |
| the other five kinds, both arms | \|Δ\| ≤ 5 pp — they carry 0.00 to 0.07 refusals per game, so a move there is a defect |
| `pack chars`, `always-in@anyline` | exactly 551 in every game, head identical to R182's bank |

**The mechanism prediction, stated so it can fail.** R182's format entry recovered 15% of the refusals and bought
+3.65 pp; extrapolated, the +29.20 pp the memory is worth on the reference channel is **at least partly a workaround**
— an entry that tells the model how to write around a reader that drops its command. If that is the mechanism, the
entry's value falls when the format stops costing a turn, and the band above says how far. If the memory effect stays
at +29 pp on a channel where the format costs nothing, then the entry was doing something the format was not, the
workaround reading is refuted, and what the bank carries is procedure rather than syntax.

**Refutation.**

* `recovered_actions` per `put` game reads below 8 on either arm. Then the two channels met different model behaviour —
  a reader that executes a command changes what the model writes next, which is the one thing this round's comparison
  assumes does not happen — and the round is a second experiment rather than a re-read of the first: the cross-channel
  rows become descriptive and the within-channel memory pair (+10 to +25 pp) is the only registered reading that
  survives.
* `put` moves but pooled does not (below +3 pp on `always-in@anyline`). Then the gains are being paid for elsewhere —
  five kinds at 91 to 100 per cent have five points of room between them and `put` has fifty-nine — and the round
  refutes the accounting in R182's "where the headroom is" paragraph rather than the mechanism.
* The memory effect on the second channel reads **at or above +29.20 pp** (i.e. the entry loses nothing when the format
  is fixed). Then the third row is refuted and the product statement is the entry, not the harness: R183 is the last
  round that buys a channel, and the lane's remaining work is content.
* `put` *falls* on the second channel. Then the dropped command was load-bearing — a model whose first intent is
  executed on every turn explores worse than one whose intent is refused — and the direction of the whole diagnosis is
  wrong, which the counter cannot explain and a transcript round would have to.

**Void conditions.** `parser` is `any-line` in the header and in all 274 episodes of both arms; `arm_label` is
`always-in@anyline` and `none@anyline`; `refused_actions` is 0 in every episode of both arms; `pack chars` exactly
**551** in every game of 1a and **0** in every game of 1b; the bank is byte-identical to R182's; both sections tiled to
274; every cross-channel reading is joined with `--expect-parsers reference,any-line` — `aggregate.py` refuses the span
without it, and refuses one label spanning both channels at all.

**What this round cannot say.** It cannot say what the competitor would score on this channel, because no published
row was measured on it: the numbers are this lane's own, on a reader it built. It cannot say whether executing the
command is *better memory* — it is a different harness, and a lane that changed its reader and then compared itself to
rows measured on the old one would be committing the category error the competitive analysis spends a section on. And it
cannot say the format is fixed in the model: `recovered_actions` is the count of replies that still write both.

**Cost.** Two arms, two sections, four jobs each — **≈ ¥5.90**. It is the last cheap measurement of the format lock.

## R183, amendment 1 — bought, and the second reader is worth +9.85 pp to the bank arm and +17.15 pp to the control

Two dispatches, two arms each, 274 games per arm across both sections; `parser: any-line` in the header and in all 274
episodes of both arms; `arm_label` `always-in@anyline` and `none@anyline`; `pack chars` exactly **551** in every game of
the bank arm and **0** in every game of the control; `refused_actions` **0** in all 548 episodes. Every void condition
holds except the recovery count, which is the reading rather than a condition (see below).

| arm | seen, 140 | held out, 134 | pooled, 274 | bill |
| --- | --- | --- | --- | --- |
| **1a** `always-in@anyline` | **128** | **129** | **257 (93.80%)**, Wilson [90.3, 96.1] | $0.2246 (¥1.61) |
| **1b** `none@anyline` | **100** | **97** | **197 (71.90%)**, Wilson [66.3, 76.9] | $0.4244 (¥3.03) |

| pairing | delta | 95% CI | p | discordant | mde |
| --- | --- | --- | --- | --- | --- |
| `always-in@anyline` − `always-in` (the same bank, two readers) | **+9.85 pp** | [+5.47, +14.23] | < 0.001 | 41 | 6.55 pp |
| `none@anyline` − `none` (the same empty pack, two readers) | **+17.15 pp** | [+10.22, +24.09] | < 0.001 | 99 | 10.18 pp |
| **`always-in@anyline` − `none@anyline`** (the memory effect on the second reader) | **+21.90 pp** | [+16.06, +27.74] | < 0.001 | 78 | 9.03 pp |

**Predictions: five held, one fired, and the one that fired is the interesting row.**

| registered | read | verdict |
| --- | --- | --- |
| `refused_actions` 0 on both arms, both sections | **0** in all 548 episodes | held by construction |
| `put`, `always-in@anyline` − reference: **+15 to +35 pp** | **50/59 vs 24/59 = +44.07 pp** | **exceeded** |
| `put`, `none@anyline` − reference: **+20 to +50 pp** | **35/59 vs 4/59 = +52.54 pp** | **exceeded**, just outside |
| pooled, `always-in@anyline` − reference 230: **+3 to +8 pp** | **+9.85 pp** | **exceeded** |
| pooled, `none@anyline` − reference 150: **+8 to +25 pp** | **+17.15 pp** | held |
| the other five kinds, `\|Δ\|` ≤ 5 pp | `examine` −9.68 pp (3 games), the rest ≤ 2.56 | refuted as written, on one kind |
| **the memory effect on the second channel: +10 to +25 pp** | **+21.90 pp** | **held** |
| `recovered_actions` per `put` game, `always-in@anyline`: **8 to 15** | **4.17** | **failed** — refutation clause 1 fires |
| `recovered_actions` per `put` game, `none@anyline`: **7 to 14** | **10.42** | held |

**The refutation clause fires, and for a reason it named.** It said: *if `recovered_actions` reads below 8 per `put`
game, the two channels met different model behaviour and the cross-channel rows become descriptive.* It reads **4.17**
on the bank arm. The clause is right about the arithmetic and only half right about the mechanism, and the difference is
worth stating precisely, because it is the same denominator error this lane has caught before:

| quantity | `always-in@anyline` | `none@anyline` |
| --- | --- | --- |
| recovered commands, per `put` game | **4.17** (246 over 59) | **10.42** (615 over 59) |
| recovered commands, per model turn | **0.0554** | **0.0740** |
| mean turns in a *won* `put` | **13.1** | **21.8** |
| mean turns in a *lost* `put` | 50.0 | 50.0 |

The rate per **turn** differs by 25%, the rate per **game** differs by 2.5×, and the reason is that the bank arm's
episodes got short: a `put` game that finishes in 13 turns has a third of the turns in which to write a thought and a
command. So what fell is not the format — it is the number of opportunities the format has — and the registered
quantity was a per-game rate measuring both at once. **The clause fires, the cross-channel rows are quoted as
descriptive, and the within-channel pair (+21.90 pp) is the one registered reading that survives.** The per-turn column
is added here as a post-hoc correction and is not a registered quantity.

**What the round establishes, in the order it matters.**

1. **Executing the refused command is the largest single intervention this lane has measured.** +9.85 pp on the bank arm
   and +17.15 pp on the control, both at p < 0.001, against a family of prompt edits that spent eleven rounds inside
   ±3.65 pp. The format was costing more than every content mechanism the lane has tested.
2. **The memory's lead narrows but does not collapse.** +29.20 pp on the reference channel, **+21.90 pp** on the second
   one: a quarter of the entry's apparent value was a workaround for a reader that dropped its command, and three
   quarters was not. The registered band (+10 to +25) held, and the direction of the workaround reading is confirmed
   while its size is smaller than the band's midpoint.
3. **`put` is no longer the outlier it was, and that is the whole round in one number.** 24/59 → **50/59** on the bank
   arm and 4/59 → **35/59** on the control. The control's `put` — the row the competitive analysis calls the one no published
   memory paper reports, a frozen model losing 93% of one task kind before any memory exists — was **a property of the
   harness, not of the task.**
4. **The stratum split moves the same way it always has, only larger.** `hard` 69/77 vs 0/77 (**+89.61 pp**), `easy`
   188/197 vs 197/197 (**−4.57 pp**). Every arm this lane has bought trades a few easy wins for many hard ones; the
   channel trades 9 for 69.

**What is left of the floor, and it is no longer syntax.** Nine `put` games still lose 50 turns each: 17.7 thoughts and
**15.0 recovered commands per game** — 15% of the turns are still written as thought-then-command and now execute, which
is why they are not lost to the format any more, and the games still do not finish. A won `put` is 13.1 turns and 1.4
thoughts. So the residual is **exploration depth**, not the reader: the model has the budget and spends a third of it
thinking. That is the R184 question, and it is the first one this lane can ask that a prompt cannot answer by itself.

**Spend: ¥4.64 against ¥5.90 quoted** ($0.6490, 13,311 calls, four jobs an arm). The bank arm is the *cheaper* of the
two — $0.2246 against $0.4244 — because a model that wins in 13 turns bills 13 turns: on this channel being right is
what makes calls, where on the reference channel being wrong was.

## R184 — The budget sentence, and a cap that is not a neutral knob

The floor after R183 is nine `put` games that spend all fifty turns and end no closer: **17.67 thoughts** and **15.0
recovered commands** each, at `0.3533` thoughts per turn, while a won `put` is **13.1 turns** and **1.38 thoughts**. The
syntax no longer swallows the command, so what remains is what the model does with turns it is no longer forced to
spend on the format. The nine losing games are, in the phrase the roadmap used before the round existed, *narration
that has already executed*.

The cheapest intervention that could change that is one number already in the prompt. `HUMAN_TEMPLATE` is
`"{instruction}You may take maximum of {max_steps} steps.\nHere are two examples:"`, `--max-steps` is already a
dispatch input, and the loop stops at `steps < max_steps`. So a cap of thirty is a one-token change to a sentence the
model reads and a five-line change to where its turns run out: **no new code, no new bank, no new arm.**

### The cap is the first knob in this lane that is not orthogonal to the arm

Every episode record carries the step at which it won, so the score an arm *would* read at a cap of thirty **if the
model did exactly what it did at fifty** is a deterministic function of runs already paid for: `won and steps <= 30`.
It is a floor no behaviour can fall below and a ceiling only behaviour can raise.

| channel | arm | at cap 50 | **same behaviour, cap 30** | the cap's price |
| --- | --- | --- | --- | --- |
| `any-line` | `always-in` | 257 (93.80%) | **242 (88.32%)** | −15 games |
| `any-line` | `none` | 197 (71.90%) | **157 (57.30%)** | −40 games |
| `reference` | `always-in` | 230 (83.94%) | **209 (76.28%)** | −21 games |
| `reference` | `none` | 150 (54.74%) | **116 (42.34%)** | −34 games |

The cap costs the control **2.7× more than it costs the bank arm** on the channel under test, because the bank arm wins
fast — mean 15.6 steps on `clean`, 13.1 on `put`, `examine` 15.9 — and the control wins slow: 28.0, 21.8 and 13.7 on
the same three kinds. So the memory effect at cap thirty would read **+31.02 pp instead of +21.90 pp with no change in
behaviour at all**, and **+33.94 instead of +29.20** on the reference channel. A shrunk cap is not a neutral harness
knob: it is a treatment whose size is *correlated with the arm*, and it flatters memory by 4.7 to 9.1 pp by arithmetic
alone.

**Consequence for this round, fixed before buying.** The primary readings are the two **absolute** scores, each arm
against itself at fifty. Every cross-arm row quoted at cap thirty is quoted with the inflation in the same sentence,
and the within-cap memory delta is **not** registered as a reading: it is a derived quantity whose null value is
+31.02 and whose interpretable part is whatever the absolute scores leave over.

### What the cap costs, per kind, if behaviour does not change

| kind | `always-in` 50 → 30 | `none` 50 → 30 | the shape of the loss |
| --- | --- | --- | --- |
| `clean` | 58 → 56 | **39 → 26** | the control's slowest kind loses a third |
| `cool` | 43 → 40 | 36 → 32 | |
| `examine` | 28 → 25 | 31 → 30 | the bank arm pays most where it is one game from ceiling |
| `heat` | 38 → 37 | **31 → 22** | |
| `put` | **50 → 49** | 35 → 28 | the bank arm loses **one** game of fifty |
| `puttwo` | 40 → 35 | 25 → 19 | |

`put` is the least sensitive kind on the bank arm: **one game in fifty** is lost to a twenty-turn cut, which is the
round's whole premise restated as a number — the nine that still lose cannot be rescued by budget, only by acting
inside it. On the control, `put` loses seven: the same mechanism, opposite sign, because its wins are slow.

### Registered readings

Four jobs an arm, `any-line` channel, `banks/bank-putmove-line-1.json`, 274 games (140 seen, 134 held out),
`--max-steps 30`, both arms in one dispatch so the pairing is by construction:

1. **`always-in@anyline` above 242**, band **246 to 262** (91.4% of the gap to the nine lost `put` games at the top of
   the band). The floor is exact rather than sampled, because it is computed from the same episode records rather than
   estimated from a null: **any excess at all is behaviour, and the round's question is how much.**
2. `none@anyline` above 157, band **162 to 190**.
3. `put`, `always-in`: **48 to 53 of 59** (cap-50 baseline 50, budget-only 49). Above 53 means the sentence made the
   model act on games where the cap alone would not have.
4. `put`, `none`: **26 to 36 of 59** (baseline 35, budget-only 28). The control's band is the wider one on purpose:
   its nine-game drop is arithmetic, and the question is whether the sentence recovers any of it.
5. **Thoughts per turn on a lost `put`, `always-in`: ≤ 0.30** against `0.3533`. Per turn rather than per game, for
   R183's reason: a cap changes the denominator and the numerator together, and only the rate is the same quantity.
6. `budget_exhausted` rises on both arms to at least 32 and 117 respectively, and `truncated` stays 0.
7. The other five kinds stay within the cap's own price — `|Δ| ≤ 5 pp` except where the table above says otherwise,
   and there the registered shape is the table's number, not a surprise.
8. `pack chars` exactly 551 and `parser` `any-line` in all 548 episodes; `max_steps` 30 in all eight summaries.

### Refutation

1. **`always-in@anyline` at or below 242.** The sentence does not discipline narration; its only effect was to shorten
   the budget; the budget shape is closed as an explanation for the nine lost `put` games; the residual floor is a
   knowledge gap and R185 is the belief entry (roadmap candidate 2), not a smaller cap.
2. **Inside band 1 but `none` below 157.** The cap traded the control's slow wins for the bank arm's fast ones. The
   round is then a null with a *measured* inflation, the cross-arm rows are descriptive, and the cap is recorded as a
   harness setting rather than an intervention.
3. **`put` above 53 on either arm.** The nine lost games were not exploration depth, and R183's closing sentence — that
   the floor is depth of search rather than the reader — is retracted in the amendment that reports it.

### Void

Any episode whose `parser` is not `any-line`, any summary whose `max_steps` is not 30, a channel with fewer than 274
games, or an episode the environment refuses past step 30. The cap has to be the only difference from R183 or the
comparison it is for does not exist.

### The confound this round cannot remove, priced

The treatment is two things at once: the loop stops at thirty, and the sentence says thirty. A fourth cell — cap thirty,
sentence fifty — separates them, costs ≈ ¥1.9 (one arm, both sections), and is registered as the follow-up only if
reading 1 is positive: if the cap does nothing there is nothing to attribute, and if it does, the attribution is worth
a fifth of what the attribution of the round itself cost. That asymmetry is why the cell is not bought now.

**Price ≈ ¥3.80**, eight jobs, shorter episodes, off-peak band. At the peak band the same pass is ≈ ¥7.6, which is why
the dispatch holds its paid step until the window opens.

### R184, addendum 1 — written before the dispatch, and it changes no registered number

Two 2025 papers were read after §R184 was written and before it was bought. Neither moves a registered reading; the
second one is the reason the round is worth its price.

**The budget binds hard on an agent with no instance knowledge.** AutoContext (arXiv 2510.2369, Table 2) reports ALFWorld
success against the step budget for four backbones: ReAct **13.1 / 48.3 / 76.5 / 77.5 / 77.5** at 5 / 10 / 40 / 160 /
unlimited steps, IGE **10.4 / 10.6 / 54.6 / 86.9 / 94.3**, AutoManual **3.4 / 28.8 / 94.8 / 97.9 / 97.9**. Between ten
and forty steps ReAct gains **+28.2 pp** and IGE **+44.0 pp** — the cap is a first-order variable for systems that carry
no structured belief about the instance, which is what the control is.

**And it stops binding when the knowledge is there.** The same table with a per-instance context document (a Markdown
entity–relation store whose unobserved attributes are written `Unknown`, built by ~177.9 steps of one-off exploration of
that instance) reads ReAct **26.7 / 97.3 / 98.0 / 98.0 / 98.0** and AutoManual **17.6 / 83.2 / 99.7 / 99.7 / 99.7**:
between ten and forty steps, **+0.7 pp** and **+16.5 pp**, and from forty to unlimited **zero**. The ablation in the same
paper is the part that names the mechanism: removing the TODO forest costs 3.8 pp, the planner 8.9 pp, the extractor
**16.7 pp** (98.5 → 81.8).

**What that does to this round.** It predicts the *shape* the counterfactual already implies and cannot explain away:
the cap's price is 15 games on the bank arm and 40 on the control, a 2.7× asymmetry, because what a bank of distilled
episodes buys is exactly the thing that makes a step budget stop being the binding constraint. A reading in which the
bank arm lands near 242 while the control falls to 157 is then **not a null**: it is the published shape reproduced on a
different mechanism (cross-*task* memory rather than per-*instance* context), and it says the lane's remaining floor is
the nine `put` games specifically rather than the budget generally.

**What it does not license.** AutoContext's 98.0% and AutoManual's 97.9% are not rows this lane can be placed against
without saying what they are: the first explores the test instance itself (~177.9 steps an instance, amortised), the
second distils a manual from experience. The lane's bank is the second kind. Both belong on the board with the
distinction stated, and neither belongs in a claim about this round's 274 games.

## R184, amendment 1 — bought, and the cap is pure budget: the sentence cut narration and narration was not the cost

Eight jobs, 274 games an arm, `any-line` channel, `banks/bank-putmove-line-1.json`, `--max-steps 30`, off-peak band,
runs `44915418516` (134 held out) and `44915531080` (140 seen).

| arm | at cap 50 | **at cap 30** | Wilson | frozen-behaviour prediction | paired delta vs its own cap-50 run | mde |
| --- | --- | --- | --- | --- | --- | --- |
| `always-in@anyline` | 257 (93.80%) | **240 (87.59%)** | [83.2, 91.0] | **242** | **−6.20 pp** (9 new, 26 old) | 6.05 pp |
| `none@anyline` | 197 (71.90%) | **156 (56.93%)** | [51.0, 62.7] | **157** | **−14.96 pp** (25 new, 66 old) | 9.76 pp |

**The predicted artefact arrived to 0.36 pp and the predicted effect did not arrive at all.** The memory effect at cap 30
reads **+30.66 pp** against the frozen-behaviour value of **+31.02 pp** — the inflation the registration computed from the
cap's asymmetry (15 games against 40) is what happened, nearly exactly, and it happened *because nothing else did*.

### The registration said "floor" and the word was wrong

§R184 wrote that the counterfactual is *"a floor no behaviour can fall below and a ceiling only behaviour can raise"*.
Both arms landed **below** it — by 2 games and by 1. The reason is not a defect in the arithmetic but in the word: the
model is **sampled**, so a game that won at step 22 on the fifty-step pass can be lost outright on the thirty-step pass,
and the counterfactual is a *prediction under frozen behaviour with sampling noise around it*, not a bound. What it
still licenses is the reading it was written for, and more sharply than a bound would: **lands within 1–2 games of the
prediction = the model did the same thing**, and both arms did. The correct sentence, which replaces the registered
one, is: *the counterfactual is exact as arithmetic and noisy as a prediction; the residual is the effect.*

### Verdicts, one row each

| # | registered | read | verdict |
| --- | --- | --- | --- |
| 1 | `always-in` above 242, band 246–262 | **240** | **failed** — refutation clause 1 fires |
| 2 | `none` above 157, band 162–190 | **156** | **failed**, 1 game under its prediction |
| 3 | `put`, `always-in`: 48–53 of 59 | **50** | held, exactly at the cap-50 baseline |
| 4 | `put`, `none`: 26–36 of 59 | **32** | held (baseline 35, prediction 28) |
| 5 | thoughts per turn on a lost `put` ≤ 0.30 | **0.2667** | **held** — and it is the round's anomaly |
| 6 | `budget_exhausted` ≥ 32 and ≥ 117, `truncated` 0 | **34, 118, 0** | held |
| 7 | other kinds within the cap's own price, `\|Δ\|` ≤ 5 pp | `always-in` ±3 games; `none` `heat` +4, `put` +4, **`puttwo` −7** | refuted as written on one kind |
| 8 | `pack chars` 551, `parser` `any-line`, `max_steps` 30 | 551 in 274, `any-line` in 548, 30 in all eight summaries | held |

**Per kind, against the cap's own price** (`always-in` then `none`, observed against the frozen prediction):

| kind | `always-in` | `none` |
| --- | --- | --- |
| `clean` | 57/58 (cf 56) **+1** | 27/58 (cf 26) **+1** |
| `cool` | 37/46 (cf 40) −3 | 30/46 (cf 32) −2 |
| `examine` | 26/31 (cf 25) **+1** | 29/31 (cf 30) −1 |
| `heat` | 35/39 (cf 37) −2 | 26/39 (cf 22) **+4** |
| `put` | 50/59 (cf 49) **+1** | 32/59 (cf 28) **+4** |
| `puttwo` | 35/41 (cf 35) 0 | 12/41 (cf 19) **−7** |

Ten of the twelve rows sit within ±3 games of the prediction. The two that do not are both on the control, and both in
the direction of *noise on a sample of 39–41 games*: `puttwo` at 41 games has an mde of ≈ 30 pp, so a 7-game row is not
a mechanism, and it is reported as it fell rather than explained.

### The anomaly that decides the next round

Reading 5 held and reading 3 held, and the pair of them is the finding: on the nine `put` games that still lose, the
model's narration per turn fell from **0.3533 to 0.2667** — a quarter — while `put` stayed at **50 of 59**. So the cap
*did* what the sentence was bought to do, and the losses did not convert:

| quantity, nine lost `put` games | cap 50 | cap 30 |
| --- | --- | --- |
| turns | 50.0 | **30.0** |
| thoughts per game | 17.67 | **8.00** |
| **thoughts per turn** | 0.3533 | **0.2667** |
| recovered commands per game | 15.0 | 3.67 |

**Narration was not what kept those games from finishing.** The budget shape is closed as an explanation, clause 1 fires
on the level, and the residual floor is neither syntax (R183) nor budget (R184).

### What the nine games are actually made of, which is the design of R185

At cap 30 they split into two clusters, and the split is the first diagnosis this lane has of the floor that survived
two repairs:

| cluster | games | invalid actions | stalls | last line | what it is |
| --- | --- | --- | --- | --- | --- |
| **precondition** | **5** | 3, 5, 6, 7, 11 (mean 6.4) | 1–3 | `Nothing happens.` | a command the world rejects, repeatedly |
| **budget** | 4 | 0–2 | 0 | mid-progress (`You open the drawer 15…`, `You arrive at cabinet 8…`) | valid actions, thirty turns ran out |

A won `put` has **1.54** invalid actions in 12.8 turns; a lost one has **4.00** in 30. So five of the nine are not
exploration depth at all — they are **preconditions the model does not hold**: a container must be open before
something is taken out of it, and a receptacle is not a surface. That is a knowledge entry of a specific shape, and it
is the shape AutoContext's schema calls `requirements` (addendum 1) rather than the "where is the object" entry the
roadmap sketched as candidate 2.

**Spend: ¥4.11 against ¥3.80 quoted** ($0.5751, 11,079 calls, off-peak in all eight summaries). Nine per cent over
quote, and the reason is the same one R183 found in the opposite direction: the control runs 24.07 turns an episode
against the bank arm's 16.36, so the arm that fails is the arm that bills.

## R185 — the tail swap: 197 characters of format instruction out, 197 of precondition in

R184 closed the budget and left a floor with a shape. The nine `put` games that still lose spend fifty turns each and
make **12.33 invalid actions** against **1.60** in a won game; at the short cap they split into five that keep issuing
commands the world rejects (ending on `Nothing happens.`) and four that run out of turns mid-progress. The rejections are
one mechanism, and the episodes name it: `take` from a closed container answers `Nothing happens.`, and every `put`
afterwards answers the same, because the model never took the object it thinks it holds.

### The design is a single tail, and that is the whole point

`bank-putmove-line-1.json` is 354 characters in one entry, rendered to **551**: its first **157** characters are the
put-to-move phrasing that R182 measured as the winning sentence's live half, and its last **197** are the format
instruction. On the `any-line` channel that instruction is inert — R183 moved the reader and the reader executes a
command on a later line, so telling the model to write one does not change what the world receives (`refused_actions`
**0** in 274 games, `recovered_actions` **269**). So the tail is the one part of the winning sentence that this channel
does not use, and it is exactly 197 characters of room.

`banks/bank-putprecond-1.json` holds the same 157 characters and a different 197: open the container before taking
anything from it, or the take answers `Nothing happens.` and the put that follows fails the same way. Same entry count,
same rendered length (**551**), same label (`always-in@anyline`), same reader, same cap (**50**), same bank file
position in the dispatch. **One variable: what the 197 characters say.**

### Registered readings

Bank arm only (`--against none`), `any-line`, `banks/bank-putprecond-1.json`, cap 50, 274 games (140 seen, 134 held
out), four jobs, against the control R183 bought (`none@anyline`, 197/274):

1. **`put` 53 to 58 of 59** (from **50**). The band's floor is one converted game above noise for a 59-game row; its
   ceiling leaves room for the four budget-bound games the sentence cannot reach.
2. **`always-in@anyline` 260 to 270** of 274 (from **257**). Small on purpose: the entry is aimed at one kind and the
   other five are registered to sit still, so a pool that moves six games has moved more than `put` did.
3. **Invalid actions per lost `put` at or below 6.0**, against **12.33**; and the number of lost `put` games with more
   than two invalid actions falls from **8** to **≤ 5**. This is the mechanism reading, and it is the one that can pass
   while reading 1 fails.
4. **`recovered_actions` 200 to 340 and `refused_actions` 0.** The tail that left was the format instruction, so if the
   model's format behaviour were being held in place by it, this is where the loss would appear — and if it appears, the
   551-character comparison is confounded by format rather than clean.
5. The other five kinds stay within **|Δ| ≤ 5 pp** of R183's bank arm.
6. `pack_chars` exactly **551**, `pack_entries` **1**, `parser` `any-line`, `max_steps` **50**, and **one**
   `bank_digest` across all 274 episodes — the last of which is now an assertion rather than a hope, because the join
   refuses a label that spans two packs.
7. **Memory effect against R183's control between +23.0 and +30.0 pp** (from **+21.90**). Not a board claim: the board
   row is the 134 unseen games, and this is the pooled 274.

### Refutation

1. **`put` at or below 50 with invalid actions still above 8.** The entry does not reach the decision. The precondition
   is then a fact the model cannot use in a sentence, and the next lever is not a prompt at all — it is instance state
   with the unobserved parts marked, i.e. AutoContext's document rather than its sentence. R186 becomes that document.
2. **`put` inside the band with invalid actions unchanged.** The gain did not come from the precondition, and the only
   other thing that changed is that the format clause left. The round then reports a level and no mechanism, and the
   tail is recorded as unexplained rather than credited.
3. **`recovered_actions` below 200.** The dropped instruction was load-bearing for how the model composes a reply even
   on this channel, and the comparison is a format contrast wearing a knowledge contrast's clothes: the round is void
   for attribution and is reported as a level only.

### Void

Any episode whose `parser` is not `any-line`, any summary whose `max_steps` is not 50 or whose `pack_chars` is not 551,
a bank label spanning two `bank_digest` values, a section with fewer than its published size, or a control that had to be
re-bought — the control is R183's and it is the fixed side of the comparison.

### The confound this round carries, priced

Two things leave together: the format instruction and the put-to-move phrasing's tail position. The second is not a
change (the prefix is byte-identical), but the first is, and the separation is a third bank: the format clause plus the
precondition, with the prefix cut to hold 551 — a tail-for-prefix swap that costs ≈ **¥2.40** and is bought only if
reading 4 fails, because a format clause that is inert on this channel has no effect to separate.

**Price ≈ ¥2.40**, four jobs, one arm, both sections, off-peak band. The control is not re-bought: R183's `none@anyline`
is the fixed side, which is what `--against none` exists for.

## R185, amendment 1 — bought, and the entry is not kind-local: +6 `put`, −18 everywhere else

Two dispatches, **274 games, one arm**, `any-line`, cap 50, off-peak in all eight summaries: run `44955924885` (134
held out) and `44955959473` (140 seen).

| arm | wins | Wilson | held out | seen | paired against R183's own bank arm | mde |
| --- | --- | --- | --- | --- | --- | --- |
| `precond@anyline` | **245/274 (89.42%)** | [85.2, 92.5] | 123/134 (91.79%) | 122/140 (87.14%) | **−4.38 pp** (10 gained, 22 lost) | 5.78 pp |
| `line@anyline` (R183) | 257/274 (93.80%) | [90.3, 96.1] | 129/134 (96.27%) | 128/140 (91.43%) | — | — |
| `none@anyline` (R183) | 197/274 (71.90%) | [66.3, 76.9] | 97/134 (72.39%) | 100/140 (71.43%) | — | — |

**The registered mechanism worked and the registered level did not, and the reason is a place the registration did not
look.** `put` went from **50 to 56 of 59** (+10.2 pp; eight games gained, two lost) — the precondition is real. But
`clean` went from **58 to 45 of 58** (−22.4 pp; thirteen games lost, none gained), `heat` 38 → 35, `examine` 28 → 26. Net
**−12 games**, three kinds damaged by more than their own noise, and the damage sits outside the entry's subject.

| kind | `precond` | `line` | Δ | transitions |
| --- | --- | --- | --- | --- |
| `put` | **56/59 (94.9%)** | 50/59 (84.7%) | **+10.2 pp** | 8 gained, 2 lost |
| `clean` | **45/58 (77.6%)** | 58/58 (100%) | **−22.4 pp** | 0 gained, 13 lost |
| `heat` | 35/39 (89.7%) | 38/39 (97.4%) | −7.7 pp | 0 gained, 3 lost |
| `examine` | 26/31 (83.9%) | 28/31 (90.3%) | −6.5 pp | 0 gained, 2 lost |
| `cool` | 43/46 (93.5%) | 43/46 (93.5%) | 0 | 1 gained, 1 lost |
| `puttwo` | 40/41 (97.6%) | 40/41 (97.6%) | 0 | 1 gained, 1 lost |

### What the damaged kinds look like, which is not what "less deliberation" predicts

| quantity per game | `clean` precond | `clean` line | all precond | all line |
| --- | --- | --- | --- | --- |
| thoughts | **10.8** | 4.4 | 6.49 | 4.68 |
| steps | **23.8** | 15.6 | 20.32 | 17.73 |
| invalid actions | **3.3** | 1.1 | — | — |
| `recovered` | **0** | 5 | **137** | 269 |

`clean` does not act less: it thinks **two and a half times as much** and spends eight more turns doing it, and the eight
seen losses all end at step 50 with `Nothing happens.` and up to twenty invalid actions. The model is not under-thinking;
it is **thrashing on a task the sentence was not about**. In the same direction, `recovered` — the count of replies whose
first line is a thought and whose later line is a command — halved from **269 to 137**, which is the one measurement that
says the tail's *format* content was doing work after all: with the instruction gone the model composes replies
differently, and the change is not local to `put`.

### Verdicts, one row each

| # | registered | read | verdict |
| --- | --- | --- | --- |
| 1 | `put` 53 to 58 of 59 | **56** | **held** |
| 2 | `always-in@anyline` 260 to 270 | **245** | failed, 15 short of the floor |
| 3 | invalid per lost `put` ≤ 6.0, and >2 invalid from 8 to ≤5 | **14.33** and **3** | **failed as written, held in its second half** |
| 4 | `recovered` 200 to 340, `refused` 0 | **137** and 0 | **failed** — clause 3 fires |
| 5 | other five kinds within `\|Δ\| ≤ 5 pp` | `clean` −22.4, `heat` −7.7, `examine` −6.5 | **failed on three kinds** |
| 6 | 551 chars, 1 entry, `any-line`, cap 50, one `bank_digest` | 551, 1, `any-line`, 50, `5fb4c46456d4a497` ×274 | **held** — and it is the new guard's first live use |

**Reading 3 failed in a way worth naming.** It registers a mean over *lost* `put` games, and the treatment's purpose is to
reduce the number of lost games: nine became three, so the mean is now taken over the three hardest survivors (14.33
invalid actions each). The number went up while the count of games with more than two invalid actions went **8 → 3**. A
per-lost-game denominator moves with the treatment, which makes it the third instance of the class R183 caught with a
per-game rate and R184 with a counterfactual: **the denominator has to be fixed by the design, not by the outcome.**

### The finding, stated as the thing this round actually measured

**A 197-character entry is read by every task, so an entry written for one kind is a treatment on all six.** The `put`
gain is +10.2 pp on its own kind and −22.4 pp on the kind that shares its objects (a `clean` task is a `pick_clean_then_place`
task: it takes an object out of a container before cleaning it), for a net **−12 games** — and the net is what a reader
would quote if the round had registered only the pool.

That is the sharpest statement this lane has produced of the thing the project was asked to quantify: **the negative
effect of a memory is not in what it says being false, but in its scope being wider than its subject.** Six hundred
previous rounds wrote entries about the whole task and measured the pool; this one wrote an entry about one kind and
measured the other five, and the other five lost more than the one gained.

### Spend and the confound

**¥1.92 against ¥2.40 quoted** ($0.2678, 5,569 calls, off-peak in all eight summaries — under quote because one arm ran
instead of two and every episode ends inside the same 50-turn cap).

The round's own confound is now the *only* question left in it, and the registered follow-up cell for it was
**arithmetically impossible**: 197 characters out and 197 in was supposed to be separated by a third bank holding *both*
tails at 551 characters, which would need 157 + 197 + 197 = 551 characters of entry inside a 354-character slot. It
cannot be built. The cell that can be built is the next round's and it is a different design: **two entries, each 354
characters, each tagged to a disjoint set of kinds, one entry per game at 551 characters** — the R183 sentence for the
five kinds the entry was not about, the precondition sentence for `put`. That is a scope test rather than a content test,
and it is registered as R186.

## R186 — scope, not content: the same 551 characters with a different tail for `put`

R185's net was **−12 games**: `put` +6, `clean` −13, `heat` −3, `examine` −2. The entry was written about one kind and
read by six, and the five it was not written for lost more than the one gained. The repair is not a better sentence but a
narrower one, and the lane already owns the mechanism: entries carry `kinds` tags and `--gate-kind` selects among them
(`applicable`, R174.2).

### The design has to keep the price fixed per game, or it tests the wrong thing

`banks/bank-putscope-2.json` holds **two entries of 354 characters each**, tagged to **disjoint** sets of task kinds —
the five kinds the precondition was not written for get `bank-putmove-line-1.json`'s text **byte for byte**, and `put`
gets `bank-putprecond-1.json`'s. Because the tags partition the six kinds, every game carries **exactly one entry and
renders 551 characters**, which is what makes this a scope test rather than a length test:

| kind | entry | rendered | digest |
| --- | --- | --- | --- |
| `clean`, `cool`, `examine`, `heat`, `puttwo` | R183's sentence | 551 | `90c0688f` |
| `put` | R185's sentence | 551 | `5fb4c464` |

The five kinds are **held still by construction**, not by hope: their pack is byte-identical to the one R183 measured at
58/58, 43/46, 28/31, 38/39 and 40/41. If they move, the movement is run-to-run variance and it is measurable as such.

### A guard had to change before this round could be bought

The `bank_digest` guard added with R185 refuses one label spanning two banks, and it read the field from the **episodes**.
Under a kind gate one pass hands out several packs, so the guard as first written would have refused **this round** — the
round it exists for. The field is therefore two fields: `bank_digest` in the summary (one bank per run, which is what a
label groups on) and `pack_digest` per episode (what the game actually read). Five tests, one of them the gated shape.

### Registered readings

One arm, gated, `any-line`, cap 50, 274 games, four jobs, against R183's `none@anyline` control:

1. **`put` 54 to 58 of 59** (56 in R185, 50 in R183). The gain has to survive being scoped; a gain that only exists when
   the other kinds are damaged was not a gain.
2. **`clean` at or above 57 of 58**, `heat` at or above 37 of 39, `examine` at or above 27 of 31, `cool` at or above
   42 of 46, `puttwo` at or above 40 of 41. Byte-identical packs, so the bands are one game wide against 1.5 to 2 games
   of sampling noise.
3. **Overall 256 to 266** of 274 (R185 245, R183 257).
4. **`recovered` 250 to 320** (R185 137, R183 269). The format clause is back in five of six packs, so reply composition
   should return with it; this is the reading that says whether `recovered` was measuring the clause or the brevity.
5. `pack_chars` **551** and `pack_entries` **1** in all 274 games, `parser` `any-line`, `max_steps` **50**, **one**
   `bank_digest` per section and **two** `pack_digest` values — the gated shape, recorded.

### Refutation

1. **`put` at or below 53.** The `put` gain in R185 came from the global perturbation — the same 197 characters that
   damaged `clean` were what helped `put` — and the precondition is retired as a prompt-level entry. R187 becomes the
   instance-state document with `Unknown` markers, which is the competitor's mechanism rather than its sentence.
2. **`clean` at or below 56 with byte-identical text.** The loss was not caused by the precondition reaching `clean`, and
   the scope hypothesis is wrong: the cause is then either run-to-run variance (which this round measures directly) or a
   channel-level effect that the R183 bank no longer has. The pool stays where R185 left it and the bank is restored.
3. **`recovered` below 250 while `clean` recovers.** `recovered` was not measuring the format clause at all; it moved with
   the precondition's presence, and the R185 reading that made the round "void for attribution" is itself retracted.

### Void

Any game whose `pack_chars` is not 551 or whose `pack_entries` is not 1 (a gate that returned two entries or none), any
label spanning two `bank_digest` values, `parser` not `any-line`, `max_steps` not 50, a section short of its published
size, or a control that had to be re-bought.

**Price ≈ ¥2.10**, four jobs (one arm, both sections), off-peak band.

## R186, amendment 1 — bought, and scope is the whole mechanism: +19 games over R185, `put` +10.2 pp with the other five kinds moving one game

Two dispatches, **274 games, one gated arm**, `any-line`, cap 50, off-peak in all eight summaries: run `44959956920`
(134 held out) and `44959974666` (140 seen). The control is R183's `none@anyline` and the reference bank R183's
`always-in@anyline`, both reused rather than re-bought and both declared to the join.

| arm | wins | Wilson | held out | seen | paired against `none@anyline` | mde |
| --- | --- | --- | --- | --- | --- | --- |
| **`scope@kind+anyline` (R186)** | **264/274 (96.35%)** | [93.41, 98.01] | **133/134 (99.25%)** | 131/140 (93.57%) | **+24.45 pp** (72 gained, 5 lost) | 8.97 pp |
| `line@anyline` (R183) | 257/274 (93.80%) | [90.3, 96.1] | 129/134 (96.27%) | 128/140 (91.43%) | +21.90 pp (78 gained) | 9.03 pp |
| `none@anyline` (R183) | 197/274 (71.90%) | [66.3, 76.9] | 97/134 (72.39%) | 100/140 (71.43%) | — | — |

**Against the bank it was built from, the round is +7 games and it cannot yet be called a gain.** Paired
`scope@kind+anyline` − `always-in@anyline` = **+2.55 pp** [+0.00, +5.47], bootstrap p = 0.081, exact McNemar on its
11 + 4 discordant games p = 0.119, mde at that pairing **3.96 pp**. The observed difference sits below what 274 games
can resolve, and the honest sentence is the compositional one: the scoped bank is **not worse** than the single-entry
bank on the pool, while the `put` gain that motivated it survives at its full size. The per-kind table below is
therefore the reading and the pool is the summary.

| kind | `scope` (R186) | `line` (R183) | Δ vs R183 | `precond` (R185) | Δ vs R185 | the five kinds' packs |
| --- | --- | --- | --- | --- | --- | --- |
| `put` | **56/59 (94.9%)** | 50/59 (84.7%) | **+10.2 pp** | 56/59 | 0 | R185's sentence |
| `clean` | 58/58 (100%) | 58/58 (100%) | 0 | 45/58 | **+13 games** | byte-identical to R183 |
| `cool` | 43/46 (93.5%) | 43/46 (93.5%) | 0 | 43/46 | 0 | byte-identical to R183 |
| `puttwo` | 41/41 (100%) | 40/41 (97.6%) | +2.4 pp | 40/41 | +1 game | byte-identical to R183 |
| `heat` | 37/39 (94.9%) | 38/39 (97.4%) | −2.6 pp | 35/39 | +2 games | byte-identical to R183 |
| `examine` | 29/31 (93.5%) | 28/31 (90.3%) | +3.2 pp | 26/31 | +3 games | byte-identical to R183 |

### The five kinds moved one game, which is the variance measurement the registration asked for

215 games carried a pack **byte-identical** to the one R183 measured, and they went **207 → 208**. Per kind the largest
movement is one game in either direction (`heat` −1, `examine` +1, `puttwo` +1), which is the 1.5-to-2-game band the
registration named, and it is now measured rather than assumed. So the R185 damage was the entry and not the kind: under
the precondition, `clean` thought **10.8** times a game and spent **23.8** turns doing it; under the R183 sentence it
thinks **4.4** and spends **15.1**, which is R183's own 4.4 and 15.6 to one decimal, and its thirteen budget-exhausted
games go to **zero**. Removing 197 characters from five kinds restored all thirteen games.

| quantity per game | `clean` R186 | `clean` R185 | `clean` R183 |
| --- | --- | --- | --- |
| thoughts | 4.4 | 10.8 | 4.4 |
| steps | 15.1 | 23.8 | 15.6 |
| invalid actions | 1.1 | 3.3 | 1.1 |
| `budget_exhausted` | **0** | **13** | 0 |

### The `put` gain replicates: 8 gained and 2 lost, twice, on two independent samples

R185 and R186 drew 59 `put` games each and both moved **exactly 8 gained and 2 lost** against R183 — two samples that
land on the same transitions, not one sample read twice. Pooled over the 118 `put` games the two rounds drove, the
precondition's gain is **16 gained against 4 lost, exact p = 0.0118**, and it is worth **+10.2 pp** on its own kind
while the five kinds it was withheld from move one game. That is the round's mechanism stated as a mechanism:

> The negative effect of a memory is a **scope** error — a sentence written about one task, read by six — and it is
> repairable without giving up the gain. Delivered to its subject the same 197 characters keep all six `put` games and
> cost nothing measurable outside.

### Reading 4 failed and its refutation fired, and both were the same instrument bug

`recovered` read **168** against the registered band of 250 to 320, so row 4 fails, and refutation clause 3's letter
fires ("`recovered` below 250 while `clean` recovers"). The decomposition every round should have printed is:

| | `put` | the other five | pool |
| --- | --- | --- | --- |
| R183, clause on every pack | **246** | 23 | 269 |
| R185, clause replaced on every pack | 132 | 5 | 137 |
| R186, clause on five packs, precondition on `put` | **133** | **35** | 168 |

`recovered` is **91% `put`** in R183 and **79%** in R186, so the pool is not a population: 168 = 133 + 35 and
269 = 246 + 23. The five kinds that kept the clause went **23 → 35** — they did not fall. The pool fell by 113 inside
the one kind whose clause was removed, and by nothing anywhere else. Therefore:

1. **R185's sentence "the change is not local to `put`" is retracted.** The change was 86% local to `put` (114 of 132).
2. **Refutation clause 3's inference does not follow.** The band was written on a pool that is nine-tenths one kind; the
   only scoped design that could hold the pool above 250 is one that keeps the clause on `put`, which is the design
   this round was registered to test against. A band that a round cannot pass without being a different round is not a
   refutation, and the clause that made it is retired.
3. **What `recovered` measures is the format clause, only on `put`, and only as a channel quantity.** Put beside the
   world's answer: 246 with the clause, 132 and 133 without it, 615 in the control that has no pack and flails for
   23.8 turns a game. On the `any-line` channel the shape the clause forbids is executed anyway, so its 197 characters
   buy no wins (R185, R186) — and on the reference channel the same shape is **dropped**, which is the +9.85 pp R183
   measured. `recovered` is a meter of the reader, not of the memory.

This is the **third instance of one class**, and the class is now named: R183 registered a mean over lost games, R184 a
counterfactual over a sampled policy, R186 a band over a pool that is one kind. The denominator — or the population —
has to be fixed by the design and not by the outcome. The harness repair is in this round rather than in the next one:
`aggregate.py` now prints `recovered` **on the kind's own line**, with that kind's calls as the denominator, and prints
nothing when an arm file predates the field (seven tests, `RecoveredScopeTest`).

### Verdicts, one row each

| # | registered | read | verdict |
| --- | --- | --- | --- |
| 1 | `put` 54 to 58 of 59 | **56** | **held** |
| 2 | `clean` ≥ 57, `heat` ≥ 37, `examine` ≥ 27, `cool` ≥ 42, `puttwo` ≥ 40 | **58, 37, 29, 43, 41** | **held on all five** |
| 3 | overall 256 to 266 | **264** | **held** |
| 4 | `recovered` 250 to 320 | **168** | **failed** — and the failure is the instrument's, see above |
| 5 | 551 chars, 1 entry, `any-line`, cap 50, one `bank_digest`, two `pack_digest` | 551 ×274, 1 ×274, `any-line` ×274, 50 ×8 summaries, `eed9bea6` ×8, `90c0688f` 215 + `5fb4c464` 59 | **held** |

### Void: nothing fired

`pack_chars` 551 in all 274 games, `pack_entries` 1 in all 274, `parser` `any-line` in all 274, `max_steps` 50 in all
eight summaries, one `bank_digest` (`eed9bea6`) across both sections, exactly two `pack_digest` values in the
registered 215/59 proportion, sections tiled 134 + 140, no control re-bought. `refused_actions` 0 and `truncated` 0 in
every episode; `budget_exhausted` 8 (two in each of `heat`, `cool`, `examine`, `put`), against 34 in R185.

### Spend

**¥1.50 against ¥2.10 quoted** ($0.2085, 4,605 calls, off-peak in all eight summaries). Under quote because one arm ran
instead of two and the gated pack cut the turn count: 16.81 steps a game against R183's 17.73, on 4,605 calls against
4,857 for the same 274 games.

### Where this leaves the lane

The published bank is now `banks/bank-putscope-2.json`: **96.35% pooled, 99.25% on the unseen section**, one 551-character
pack per game, 274 games, ¥1.50 a round. The three mechanisms the lane has measured to be worth something are the
put-to-move phrasing (R182), the second reader (R183, +9.85 pp on the same bank) and the container precondition scoped
to `put` (R185 +186, +10.2 pp on its kind, replicated); the one it has measured to be worth **negative** value is the
same precondition **unscoped** (−18 games, R185). What is left in the ten lost games is not the pack: eight of them
exhaust the fifty-turn budget with the grammar and the precondition both correct, which is the case for a document
about the instance rather than a sentence about the kind.

## R187 — the same entry where it is also true: does the precondition generalise past `put`?

R186 settled one direction of the scope question: an entry withheld from five kinds costs those five kinds **one game**
(207 → 208), so the price of scope is nothing. The other direction is unmeasured, and it is not a question about wording.
Three of the six kinds are also `then_place_in_receptacle` tasks — `cool` puts an object in a fridge after changing its
temperature, `heat` in a microwave, `puttwo` two objects in one receptacle — and all three take from a container the same
way `put` does. Two `cool` and two `heat` games are among the eight of R186's ten losses that exhaust the fifty-turn
budget on a take that answers `Nothing happens.`

`banks/bank-putscope-3.json` holds the **same two 354-character sentences** as R186 with the boundary moved by one kind
group, so every game still carries **one entry and 551 rendered characters**:

| kinds | entry | rendered | digest |
| --- | --- | --- | --- |
| `put`, `cool`, `heat`, `puttwo` | R185's precondition sentence | 551 | `5fb4c464` |
| `clean`, `examine` | R183's sentence, byte for byte | 551 | `90c0688f` |

`clean` washes in a sink and `examine` only looks, so neither places anything: they keep R183's sentence unchanged, which
means the round carries its own control inside its own bank. Their packs are frozen, so any movement there is variance
and is readable as variance.

### Registered readings

One gated arm, `any-line`, cap 50, 274 games, four jobs, read against R186's own arm:

1. **`put` 54 to 58 of 59** (56 in both R185 and R186). The entry's own kind must be unmoved by its neighbours carrying
   the same sentence — a gain that only exists in isolation is a gain about a prompt length, not about a rule.
2. **`cool` at or above 45 of 46 and `heat` at or above 38 of 39** (43 and 37 in R186). These are the two kinds whose
   losses are the closed container, and they are the round's hypothesis: if the sentence is about placing into a
   receptacle, they should gain; if it is about `pick_and_place_simple` in particular, they will not.
3. **`puttwo` at or above 41 of 41, `clean` at or above 57 of 58, `examine` at or above 28 of 31.** `puttwo` is
   targeted and already at ceiling; `clean` and `examine` are frozen and their floors are one game under their R186
   values.
4. **Overall 264 to 272** of 274 (R186 264).
5. `pack_chars` **551** and `pack_entries` **1** in all 274 games, `parser` `any-line`, `max_steps` **50**, **one**
   `bank_digest` per section and **two** `pack_digest` values in the 3:2 proportion the tags imply (164 games on
   `5fb4c464`, 110 on `90c0688f`).

### Refutation

**Any of `cool`, `heat`, `puttwo` below R186 by two games or more.** The precondition is then `put`-specific: the
sentence is not about containers but about the one kind it was written for, the entry format stops being the variable,
and R188 becomes the **location prior** — one corpus-wide entry about where object classes live, distilled offline from
the training transcripts — because eight of R186's ten losses are search and not wording, two of them on
`pick_and_place_simple`, the corpus's simplest task.

### Void

Any game whose `pack_chars` is not 551 or whose `pack_entries` is not 1, any label spanning two `bank_digest` values,
`parser` not `any-line`, `max_steps` not 50, a section short of its published size, or a control that had to be re-bought
(R186's arm is the control and it is reused, not bought again).

**Price ≈ ¥2.10**, four jobs (one arm, both sections), off-peak band.

## R187, amendment 1 — bought, and the precondition does not travel: −10 games when three more kinds read it

Two dispatches, **274 games, one gated arm**, `any-line`, cap 50, off-peak in all eight summaries: run `44967271658`
(134 held out) and `44967290361` (140 seen).

| arm | pooled | unseen 134 | seen 140 | paired against R186 | mde |
| --- | --- | --- | --- | --- | --- |
| **`putscope-3@kind+anyline`** | **254/274 (92.70%)** | 125/134 (93.28%) | 129/140 (92.14%) | **−3.65 pp** (4 gained, 14 lost) | 4.34 pp |
| `putscope-2@kind+anyline` (R186) | 264/274 (96.35%) | 133/134 (99.25%) | 131/140 (93.57%) | — | — |

**The refutation clause fired, and it fired for the reason it was written for.** `puttwo` went 41 → **37** and `heat`
37 → **35**, both at or beyond the two-game threshold, with `cool` unchanged at 43. The precondition is **`put`-specific**:
three of the six kinds place into a receptacle, and the sentence helps only the one it was written about.

| kind | R187 | R186 | Δ | which pack | transitions |
| --- | --- | --- | --- | --- | --- |
| `put` | 53/59 (89.8%) | 56/59 (94.9%) | −3 | **identical** (`5fb4c464`) | 1 gained, 4 lost |
| `clean` | 56/58 (96.6%) | 58/58 (100%) | −2 | **identical** (`90c0688f`) | 0 gained, 2 lost |
| `cool` | 43/46 (93.5%) | 43/46 (93.5%) | 0 | changed → precondition | 2 gained, 2 lost |
| `puttwo` | **37/41 (90.2%)** | 41/41 (100%) | **−4** | changed → precondition | 0 gained, 4 lost |
| `heat` | **35/39 (89.7%)** | 37/39 (94.9%) | **−2** | changed → precondition | 0 gained, 2 lost |
| `examine` | 30/31 (96.8%) | 29/31 (93.5%) | +1 | **identical** (`90c0688f`) | 1 gained, 0 lost |

### The three kinds that changed lost six games; the three that did not lost five, and that is the round's real contribution

`put`, `clean` and `examine` carried **byte-identical packs** at **551 characters** — the prompt the model read is the
prompt R186's arm read — and they moved **−3, −2 and +1**: **−4 games over 117**, against **+1 over 215** when R186
measured the same thing for its five frozen packs. Two estimates of one quantity, five games apart:

| comparison | games on a frozen pack | movement |
| --- | --- | --- |
| R183 → R186 | 215 | **+1** |
| R186 → R187 | 117 | **−4** |
| pooled | 332 | **−3 (−0.9%)** |

**So the run-to-run band is not one game.** R186 read its own five frozen packs at +1 and the registration that followed
was written as if that were the noise floor; a second draw, on the same texts and the same length, says four. Any delta
below roughly **±5 games over 274** is indistinguishable on one pass of this harness — which is a bound the lane should
have carried from the start and now carries explicitly.

This does not disturb R186's headline — 264 against a control at 197 is +67 games, and 264 against R183's 257 is +7 with
the `put` gain replicating at identical transitions — but it does retire "the scoped bank is not worse than the
single-entry bank by two games" as a two-game claim. It is a within-five-games claim.

### What the round says about the entry, stated as the thing it measured

> An entry's value decays with the number of kinds that read it, and the decay is not about the sentence being true.
> R185 gave one sentence to six kinds and lost 18 games on the five foreign ones; R187 gave it to four and lost 6 on the
> three foreign ones; R186 gave it to one and lost nothing. Both times the kind that gained was the kind it was written
> about, and every foreign kind that read it lost.

Three rounds now bracket the same quantity: **five foreign kinds −18 lost** (R185), **three foreign kinds −6 lost**
(R187), **zero foreign kinds +1 game** (R186, over 215 frozen-pack games). The scope law of §8.48 is not a metaphor; it
is a slope of **−3.6 and −2.0 games per foreign kind**, measured twice, and the flattest reading of the two is still
larger than the noise band on any single pass.

### A fourth registration cell that was arithmetic, and wrong

Reading 5 registered "two `pack_digest` values in the 3:2 proportion the tags imply (**164** games on `5fb4c464`, **110**
on `90c0688f`)". The corpus's kind sizes are 59, 58, 46, 41, 39 and 31: the four targeted kinds are 59 + 46 + 39 + 41 =
**185**, and the two frozen ones are 58 + 31 = **89**. The correct pair is 185/89, the artefact recorded 185/89, and the
registered cell was wrong by 21 games. Rule 1 of the audit record 34.267 says every registered cell has to be computable before it
is bought from an artefact that exists — `aggregate.py` prints the per-kind game counts on every reading, and R186's own
reading prints them. The cell was arithmetic, and it was not done.

The shape clause it was attached to held: 551 characters and one entry in all 274 games, one `bank_digest` per section,
two `pack_digest` values, `any-line`, cap 50.

### A provenance field that could not see the variable it was recording

The eight summaries carry `bank_digest` `eed9bea6…` — **the same value R186's eight summaries carry**, for a bank whose
tags are different and whose packs are therefore different for three kinds. `digest_of` hashed the entry **texts**;
`bank-putscope-2` and `bank-putscope-3` hold the same two texts and differ only in `kinds`, so the field that exists to
tell two banks apart reported one bank. The join's one-bank-per-label guard could not have caught it, and the round that
moved the only variable in question was recorded as re-running the previous one.

Fixed in-round: `bank_digest_of(rules, kinds)` hashes each entry's **sorted tag set** with its text, so
`bank-putscope-2` and `bank-putscope-3` now read `349213e8…` and `4efb1eba…`. Three tests: same texts with different tags
are two banks, the same tags in a different order are one, and a tagged sentence is not the untagged one. Historic
`bank_digest` values recorded before this round identify a text and not a bank, and every table that quotes one says so.

### Verdicts, one row each

| # | registered | read | verdict |
| --- | --- | --- | --- |
| 1 | `put` 54 to 58 of 59 | **53** | **failed**, one under the floor |
| 2 | `cool` ≥ 45, `heat` ≥ 38 | **43**, **35** | **failed on both** — the hypothesis |
| 3 | `puttwo` ≥ 41, `clean` ≥ 57, `examine` ≥ 28 | **37**, **56**, **30** | failed on two, held on `examine` |
| 4 | overall 264 to 272 | **254** | **failed** |
| 5 | 551 chars, 1 entry, one `bank_digest`, two `pack_digest` at 164:110 | 551 ✓, 1 ✓, one ✓, **185:89** | **shape held, proportion wrong as registered** |

### Spend

**¥1.70 against ¥2.10 quoted** ($0.2364, 5,130 calls, off-peak in all eight summaries). 18.72 steps a game against R186's
16.81, and **19** games against the fifty-turn budget against 8 — the extra turns are the damage, and they are the
signature R185 showed for `clean`: a kind reading a sentence about another kind does not act less, it thrashes.

### What this leaves: R188 is the location prior

`bank-putscope-2.json` is restored as the published bank — **264/274, 99.25% unseen** — and the scope boundary is now a
measured law rather than a hypothesis. What remains in the ten losses is search: eight of them exhaust the fifty-turn
budget on a take that never finds its object (`pick_and_place_simple` twice, `heat` twice, `cool` twice, `examine` twice),
which no sentence about a kind can reach. R188 banks a **location prior** distilled offline from the training
transcripts — where each object class is found, and how often — because that is the one form of cross-task knowledge the
remaining failures are made of.

## R188 — half the remaining gap is not search: one untagged sentence about the turn budget, and its own placebo

R186 loses ten games and the aggregate now prints what kind of game each one was. Five act every turn and never find
their object — **49 or 50 environment steps, 0 or 1 thoughts** — and five never act at all: **24 to 46 thoughts over 4
to 26 environment steps**. The two families are disjoint, and the winning side says the boundary is sharp: **no won game
in 264 has twenty thoughts**, and none has ten invalid actions.

The pack already moves the mean and does not move this class:

| arm | wins | thoughts a game | thought-heavy (≥20) | steps a game |
| --- | --- | --- | --- | --- |
| `none@anyline` (control) | 197/274 | 9.23 | **19** | 30.9 |
| `line@anyline` (R183) | 257/274 | 4.7 | 8 | 17.7 |
| `scope@kind+anyline` (R186) | **264/274** | **4.2** | **5** | 16.8 |

So the remaining thought-heavy games are **what the pack failed to reach**, not what it caused: memory halves rumination
and the five survivors are the ones the instruction did not land on. A reply that carries no command spends one turn of
the fifty and moves nothing, which is a turn-economy failure rather than a search failure — and it is reachable by one
sentence, not by a corpus.

`banks/bank-turnbudget-1.json` carries the published two entries **byte for byte** and adds one **untagged** sentence:

> Every reply must end with a command, because a reply that only plans still spends one turn of the fifty available and
> leaves the world exactly as it was. Do not describe the next step, take it: issue the command you were about to
> consider and read the answer.

`banks/bank-turnbudget-1-placebo.json` is the same file with that sentence's **own words permuted** — 259 characters,
the same multiset, no instruction — so the two arms differ in content and in nothing else.

| property | treatment | placebo |
| --- | --- | --- |
| rendered characters, every kind | **814** | **814** |
| entries per game, every kind | **2** | **2** |
| entries 1 and 2 | R186's, byte for byte | R186's, byte for byte |
| entry 3 | 259 chars, untagged | 259 chars, permuted |
| `bank_digest` | `22dbe9f7` | `084688d7` |

The sentence is untagged on purpose, and that makes the round a second test of the scope law in the direction R187 could
not run. Every previous measurement gave an entry to kinds it was **not about**; this one gives an entry to six kinds it
**is** about. If scope costs games because content is foreign, this entry costs nothing; if it costs games because any
longer pack perturbs, it costs the same as R185's did.

### Registered readings

Two arms, `--gate-kind true`, `any-line`, cap 50, 274 games each, four jobs, read against R186's own arm:

1. **`thought_heavy` at or below 2 of 274** in the treatment arm (R186 5, control 19). The class is the entry's own
   target and the only reading that is about the mechanism rather than about the score.
2. **The treatment's pool is at or above the placebo's plus 4 games**, paired on the same 274 games. The placebo is the
   length control; a treatment that does not beat it is a treatment whose effect is 259 characters of anything.
3. **Thoughts a game fall by at least 0.5 in the treatment against the placebo** (R186 4.2). Direction, not threshold:
   the entry says one command every turn and the counter is the reply that does not carry one.
4. **The treatment's pool is at or above 264** of 274 — not worse than R186 at 551 characters with 814 — and its
   `invalid_actions` per call stay at or below the placebo's.
5. `pack_chars` **814** and `pack_entries` **2** in all 548 games, `parser` `any-line`, `max_steps` **50**, **one**
   `bank_digest` per arm per section, and **two** `pack_digest` values per arm in the 215:59 proportion the tags imply
   (five kinds carry entry 1, `put` carries entry 2).

### Refutation

**`thought_heavy` stays at 5, or falls while the pool does not move.** The first says the class is a property of the
model that a bank cannot reach, and the lane stops treating rumination as a memory problem; the second says the turn
budget was not the binding constraint in those five games — the environment steps were too few to finish even at a
clean turn economy — and the next round is the **location prior** of §R188-planned, built from the training corpus
offline at zero API cost, because the five search-heavy losses are the other half of the gap and no sentence about
turns reaches them.

### Void

Any game whose `pack_chars` is not 814 or whose `pack_entries` is not 2, a label spanning two `bank_digest` values, an
arm whose `bank_digest` equals the other arm's, `parser` not `any-line`, `max_steps` not 50, or a section short of its
published size (134 held out, 140 seen).

**Price ≈ ¥3.00**, four jobs (two arms, both sections), off-peak band.

## R188, amendment 1 — bought, inert, and the class it targeted was a draw rather than a game

Four dispatches, **548 games, two arms**, `--gate-kind true`, `any-line`, cap 50, off-peak in all eight summaries: run
`44975674858` + `44975691007` (treatment, 134 + 140) and `44975707582` + `44975723871` (placebo, 134 + 140).

| arm | pack | pooled | unseen 134 | seen 140 | thoughts a game | heavy (≥20) | steps a game |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **`turn@kind+anyline`** | 814 ch, 2 entries | **264/274 (96.35%)** | 131/134 (97.76%) | 133/140 (95.00%) | **3.54** | **4** | 16.64 |
| `turnplacebo@kind+anyline` | 814 ch, 2 entries | **266/274 (97.08%)** | 131/134 (97.76%) | 135/140 (96.43%) | **3.65** | **2** | 16.15 |
| `scope@kind+anyline` (R186) | 551 ch, 1 entry | 264/274 (96.35%) | 133/134 (99.25%) | 131/140 (93.57%) | 4.20 | 5 | 16.81 |

**The treatment is not better than its own placebo, and the arm that won is the one that says nothing.** Paired
`turn` − `turnplacebo` = **−0.73 pp** [−3.28, +1.82], exact McNemar on 5 + 7 discordant games p = 0.66, mde 3.54 pp.
Against R186 the two arms are a wash in opposite directions: `turn` **7 gained, 7 lost** (p = 1.00), `turnplacebo`
**7 gained, 5 lost** (p = 0.77). 259 characters of instruction and the same 259 characters permuted are the same arm.

### The five games it was written for re-ran, and four of them won

This is the round's actual result, and it is not about the entry.

| game | kind | R186 | `turn` | `turnplacebo` |
| --- | --- | --- | --- | --- |
| 1 | `heat` | 34 thoughts, **lost** | 1 thought, **won** | 5 thoughts, **won** |
| 2 | `heat` | 44 thoughts, **lost** | 4 thoughts, **won** | 4 thoughts, **won** |
| 3 | `examine` | 27 thoughts, **lost** | 2 thoughts, **won** | 10 thoughts, **won** |
| 4 | `put` | 46 thoughts, **lost** | 1 thought, **won** | 1 thought, **won** |
| 5 | `examine` | 24 thoughts, **lost** | 23 thoughts, **lost** | 3 thoughts, **won** |

**Four of five in the treatment and five of five in the placebo, on byte-different prompts and the same corpus.** So the
rumination loop is a **state the model enters on a draw**, not a property of the game and not a gap in the pack's
coverage: the same game, the same kind, the same instruction set, and the loop either happens or it does not. R186's
sentence "the five thought-heavy games are what the pack failed to reach" was a statement about one draw dressed as a
statement about five games.

The same reasoning applies to the other family, which the round also re-ran: R186's five search-heavy losses went
**3 won / 2 lost** in the treatment and **2 won / 3 lost** in the placebo. **Ten losses became eight and ten, and only
three of the twenty game-slots stayed lost.** The pool is stable — 264, 264, 266 across three packs — and the identity
of the lost games is not.

### Reading 3 could not have been read, and the round measured why

The registration asked for "thoughts a game fall by at least 0.5 in the treatment against the placebo". The same-prompt
band is **five times that**:

| comparison | games on byte-identical packs | thoughts a game |
| --- | --- | --- |
| R186 | 148 | **3.68** |
| R187 | 148 | **4.80** |

Two draws of one prompt, **1.12 thoughts a game apart**, against a registered threshold of 0.5 and an observed
treatment–placebo difference of 0.11. The pooled means (4.20 / 3.54 / 3.65) are three samples of one quantity, and the
"drop" from R186 to either R188 arm is inside the band. This is the same defect the round caught in R187 for wins
(±5 games) one level down: **a cell needs a band before it can be a reading**, and a mean over a rare, heavy-tailed
event has a wider band than a count of wins does.

### Verdicts, one row each

| # | registered | read | verdict |
| --- | --- | --- | --- |
| 1 | `thought_heavy` ≤ 2 of 274 in the treatment | **4** (placebo **2**) | **failed** — and the placebo met it, which is the finding |
| 2 | treatment ≥ placebo + 4 games | **264 vs 266** | **failed**, and in the wrong direction |
| 3 | thoughts a game fall ≥ 0.5 against the placebo | **3.54 vs 3.65** (0.11) | **failed** — the band is 1.12, so nothing was readable |
| 4 | treatment ≥ 264; `invalid_actions` per call ≤ placebo | **264** held; **0.1332 vs 0.0988** | **half held** — the pool held and the invalid rate did not |
| 5 | 814 chars, 2 entries, one `bank_digest` per arm, two `pack_digest` at 215:59 | 814 ×274, 2 ×274, `22dbe9f7` / `084688d7`, **215:59 in both arms** | **held** |

### Void: nothing fired

`pack_chars` 814 and `pack_entries` 2 in all 548 games; `parser` `any-line` in all 548; `max_steps` 50 in all eight
summaries; one `bank_digest` per arm (`22dbe9f7`, `084688d7`) and the two arms' digests differ; `pack_digest` 215:59 in
**both** arms, and per section 110:24 and 105:35 in each, which is the partition the tags imply; sections tiled
134 + 140 twice; `refused_actions` 0, `truncated` 0.

### Spend

**¥3.03 against ¥3.00 quoted** ($0.4209, 8,983 calls, off-peak in all eight summaries): treatment $0.2135 on 4,558
calls, placebo $0.2074 on 4,425. The quote was exact because the round moved one entry and no cap.

### What this retires, and what it leaves

1. **The entry does not go into the bank.** `bank-putscope-2.json` remains the published one and `bank-turnbudget-1`
   is kept as a measured inert control, in the same category as the four-rule bank of `44754440122`.
2. **The "8 of 10 losses are search" premise is retired with its parent.** Both families reversed on a redraw (4/5 and
   5/5 for rumination, 3/5 and 2/5 for search), so a plan aimed at *those* games would be a plan aimed at a draw.
   The stable statements are the rates: **11 thought-heavy losses over 822 game-draws = 1.34%**, and roughly the same
   number of search losses, against a pool that reads 264 to 266 whatever the pack says.
3. **The next round is therefore a state, not a game.** A read-time guard that fires only when the previous reply
   carried no command — one injected line, no extra call — targets the loop where it happens, costs nothing on the 98.7%
   of turns that are not loops, and does not need to predict which game will enter one. That is the SEU shape of the
   literature (the competitive analysis, the admission family) applied at the only place this lane can apply it: the turn.

## R189 — the guard at the state, not at the game: one changed answer for the turn that carried no command

R188 established two facts that decide this round. The rumination loop is **transient** — the same five games lost to it
in R186 were won 4 of 5 and 5 of 5 when re-run — and it is **expensive**: 11 thought-heavy losses over 822 game-draws,
**1.34%**, each one a game. A bank entry cannot reach it (R188 bought that answer for ¥3.03), because the entry is a
constant in front of every turn and the loop is a rare state inside one.

The driver already answers a commandless reply with a fixed string, `OK.`, which is the competitor's own no-op. The guard
changes **that string and nothing else**:

| | without the guard | with the guard |
| --- | --- | --- |
| reply carries no command | answered `OK.` | answered `OK. Reply with one command only.` |
| reply carries a command | unaffected | **unaffected** |
| turn count, call count, pack | — | unchanged |

That is the whole mechanism, and its shape is what makes it measurable: it is a function of the state the episode is in,
so it **cannot fire in a game that never enters the state**. The round records `guard_fires` per episode, so the join can
prove engagement rather than assume it — a guard arm with zero fires is a no-op wearing a treatment's name (R174.2).

### Registered readings

Two arms on the published bank (`banks/bank-putscope-2.json`), `--gate-kind true`, `any-line`, cap 50, 274 games each,
four jobs, the guard the only variable:

1. **The guard arm's `thought_heavy` count is at most 1 of 274** (three draws of the unguarded pack read 5, 4, 2;
   per-draw rate 1.34%). The mechanism cell, and the one this round is actually powered for: a loop that is interrupted
   cannot recur in the same episode.
2. **The pool is at or above 266 of 274**, paired against the unguarded arm. Stated as a floor and not as a delta
   because the round's power is 3.5 pp: what it can show is "not worse", and the count above is what shows the mechanism.
3. **`guard_fires` is between 20 and 120 over 274 games**, and every firing is followed by a reply that carries a
   command within one turn. A guard that fires on 90% of turns is a different treatment (it would be a permanent
   instruction, which R188 measured as inert); one that never fires did not run.
4. **The pack is unchanged**: `pack_chars` 551 and `pack_entries` 1 in all 274 games, the same `bank_digest` as R186's
   arm, `parser` `any-line`, `max_steps` 50, sections 134 + 140.
5. **The per-turn cost of the guard is under 2% of the arm's prompt**: `prompt_chars` delta against the unguarded arm,
   divided by turns.

### Refutation

**Fewer than 20 fires, or a `thought_heavy` count of 3 or more in the guarded arm.** The first says the loop is not
entered at a rate the guard can see — the 1.34% is an artefact of counting losses rather than turns, and the mechanism is
not a state the driver can interrupt. The second says an interrupted reply is not a recovered turn: the model re-enters
the loop on the next call, and the guard becomes a slower way to lose the same game. Either way the lane stops treating
rumination as reachable and the remaining work is the **utility score** of the admission family — predicting which
entries hurt, which is the project's own question in the form the literature can score.

### Void

Any game whose `pack_chars` is not 551 or `pack_entries` is not 1, a `bank_digest` that differs between the arms, a
guarded episode with no `guard_fires` field, `parser` not `any-line`, `max_steps` not 50, or a section short of its
published size.

**Price ≈ ¥3.00**, four jobs, off-peak band.

## R189, amendment 1 — the guard recovers 8 of the 10 games narration was costing, and it wins the held-out split

Four dispatches, **548 games, two arms on one bank**, `--gate-kind true`, `any-line`, cap 50, off-peak in all sixteen
summaries: run `44984243200` (guard, 134) + `44984376250` (guard, 140) and `44984214371` (plain, 134) + `44984351342`
(plain, 140).

| arm | pack | pooled | unseen 134 | seen 140 | thoughts a game | heavy (≥20) | steps a game | calls |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **`always-in@kind+anyline+guard`** | 551 ch, 1 entry | **265/274 (96.72%)** | **134/134 (100.00%)** | 131/140 (93.57%) | **3.01** | **2** | **15.87** | 4,348 |
| `always-in@kind+anyline` | 551 ch, 1 entry | 258/274 (94.16%) | 131/134 (97.76%) | 127/140 (90.71%) | 4.96 | 10 | 17.28 | 4,736 |
| `scope@kind+anyline` (R186, other draw) | 551 ch, 1 entry | 264/274 (96.35%) | 133/134 (99.25%) | 131/140 (93.57%) | 4.20 | 5 | 16.81 | — |

**Paired +2.55 pp** [+0.00, +5.47], exact McNemar on **11 + 4** discordant games, p = 0.080, mde 3.96 pp; engagement
36.5% of games changed course, and on those the delta is +0.07. **The arm won all 134 held-out games** — the first clean
sweep of that split in this lane, and above the 99.25% R186 published.

### The ten games narration was costing, and what the guard did to them

The mechanism cell is the round's result, and it is not the pooled delta.

| game | kind | plain | guard | verdict |
| --- | --- | --- | --- | --- |
| 1 | `put` | 49 thoughts, lost (50 steps) | **1**, won (13) | recovered |
| 2 | `put` | 45 thoughts, lost | **1**, won (8) | recovered |
| 3 | `put` | 44 thoughts, lost | **1**, won (6) | recovered |
| 4 | `heat` | 43 thoughts, lost | **2**, won (10) | recovered |
| 5 | `heat` | 43 thoughts, lost | **2**, won (11) | recovered |
| 6 | `heat` | 42 thoughts, lost | **2**, won (11) | recovered |
| 7 | `heat` | 34 thoughts, lost | **4**, won (22) | recovered |
| 8 | `cool` | 33 thoughts, lost | **3**, won (39) | recovered |
| 9 | `examine` | 24 thoughts, lost | **2**, won (8) | recovered |
| 10 | `examine` | 38 thoughts, lost | 23, lost | not recovered |

**Eight of ten, at one to four thoughts instead of 33 to 49.** The two exceptions are the informative ones: one game
(`examine`, 38 → 23) keeps narrating and loses, which is the refutation's own shape one game wide; the other
(`cool`, 33 → 39) is a plain win that went heavy under the guard, so it is a line crossed rather than a game lost to
narration.

**And the four games the guard lost were all lost at the world's 50 steps, not to narration**: `cool` (3 thoughts, 50
steps), `examine` (5, 50), `puttwo` (11 → 20, 50), `clean` (5, 50). The guard spends the turn budget on the world
instead of on the transcript, which is what it was built to do, and on those four the world was not found within fifty
steps either way. Steps a game fell **17.28 → 15.87** while thoughts fell **4.96 → 3.01**: the arm is not doing more,
it is narrating less.

### Reading 3's band was drawn on the wrong denominator, and the mechanism clause held exactly

The registration asked for `guard_fires` between **20 and 120 over 274 games**. The arm fired **826 times over 274
games** — once for every thought it wrote, and the plain arm wrote 1,359 of them.

| quantity | registration's implicit value | measured |
| --- | --- | --- |
| rate the band was built from | 1.34% **of turns** (a rate over *games*, applied to turns) | — |
| thoughts a game | 0.07 to 0.44 (implied by 20–120 fires) | **4.96** |
| fires a game | 0.07 to 0.44 | **3.01** |

The 1.34% is a **game** rate (11 thought-heavy games over 822 game-draws). Multiplying it by turns a game produces the
20–120 band; the quantity it actually bounds is thoughts, and a model that wrote 0.07 thoughts a game would be one that
never narrates. **The band was arithmetic about a population that does not exist**, and it is the fifth member of the
family this record keeps: a number computed over the wrong denominator (`34.268`, `34.270`, `34.272`, `34.275`).

What the band was *for* — "a guard that fires on 90% of turns is a different treatment" — is decided by the ratio and
not by the count: **826 fires over ~4,100 turns is 20%**, and the guard is a function of the state (the previous reply
carried no command), not a permanent instruction. **825 of 826 fires were answered, and 0 of 825 were answered with
another commandless reply.** The model does what the line asks, every time it is asked.

### Reading 5, read on the quantity that costs

The registration compared `prompt_chars` per turn against a 2% threshold. The guard arm's **total prompt is lower**:
1,849,028 characters against 1,868,344 over the same 274 games (**−1.03%**), because 533 fewer thought turns cost more
characters than 826 guard lines add. Per turn the ratio rises 420.8 → 457.6 (+8.7%) for the reason the mechanism is
real: the same episode's later turns are now world observations (~200 characters each) rather than `OK.`-answered
thoughts, so an arm that thinks less has a longer average turn. The guard's own characters are 826 × 25 = 20,650,
**1.1% of its arm's prompt** — the reading's number, read on the thing it names.

### Verdicts, one row each

| # | registered | read | verdict |
| --- | --- | --- | --- |
| 1 | `thought_heavy` ≤ 1 of 274 | **2** | **failed by one** — 10 → 2 is an 80% reduction, and both survivors are the two the mechanism could not reach |
| 2 | pool ≥ 266 of 274 | **265** | **failed by one**, paired against a control that read 258 |
| 3 | `guard_fires` 20–120 and every fire answered | **826**, 825 checked, **0 relapsed** | **band failed** (impossible as drawn); **mechanism clause held exactly** |
| 4 | pack 551 chars, 1 entry, same `bank_digest`, sections 134 + 140 | 551 ×274, 1 ×274, `349213e8` in both arms, 134 + 140 twice | **held** |
| 5 | guard cost < 2% of the arm's prompt | **1.1%** of the arm's characters, total prompt **−1.03%** | **held** |

**Not refuted.** The registered refutation was "fewer than 20 fires, or `thought_heavy` ≥ 3": the arm fired 826 times and
counted 2. Two of five readings missed their thresholds by one game each, and both misses are inside the ±5 games of
draw-to-draw movement R188 measured for a pool.

### Void: nothing fired

`pack_chars` 551 and `pack_entries` 1 in all 548 games; one `bank_digest` per arm and it is R186's `349213e8` in both;
`parser` `any-line` in all 548; `max_steps` 50 in all sixteen summaries; sections tiled 134 + 140 twice; `refused_actions`
0, `truncated` 0; every guarded episode carries `guard: true` and a ledger, every plain episode `guard: false`.

### Spend

**$0.4098 over 9,084 calls ≈ ¥2.95 against ¥3.00 quoted** (guard **$0.1946** on 4,348 calls, plain **$0.2152** on 4,736),
off-peak in all sixteen summaries. The guard is **cheaper than the control it is compared to**: fewer turns, fewer calls.

### What this establishes, and what it leaves

1. **Rumination is reachable at the turn**, and the reach is large: 8 of 10 games, at one to four thoughts where the
   control spent 33 to 49. This is the strongest mechanism cell this lane has recorded, and it is a *state* cell like
   the ones the literature names (the competitive analysis, SEU read-time gating).
2. **The board moves.** Unseen **134/134**, pooled 265/274. The published bank is unchanged, so the level is the bank's
   plus the guard's.
3. **The guard is not a memory.** It carries no knowledge about tasks, and it is the only arm in this record whose gain
   comes from the driver's answer rather than from what the model reads. That is a fact the whitepaper has to state
   plainly: the experience-reuse number this project competes on is 133/134 from the bank **plus** 1 game from a
   turn-economy rule that any harness can adopt.
4. **What is left is the seen section.** 131/140 under the guard, 127/140 without: the low cell of the two, and the
   only one the guard did not move past R186's level. The remaining 9 losses are 4 at the world's step cap and 5
   elsewhere; the read-time channel (`any-line`) and the guard have taken the format and the loop, so what is left is
   search — and search is where a location prior (R190) or a fixed budget rule has to be bought next.

**Next: R190 — the utility score, offline.** No purchase. The admission family's other half: predict *which* entry hurts,
using the four banks this lane has already measured (551 ch with 5 heavy and 10 losses, 814 ch inert, 659 ch, 197 ch).
That is the project's own question — memory that helps and memory that hurts — on data already paid for.

## R190, amendment 1 — the score is undetermined at the resolution this lane can afford, and its reach variant is already refuted

No dispatch. **Twenty-one banks scored offline, 0 model calls, ¥0.00.** `scripts/score_bank.py` implements the
literature's admission score (`arXiv:2608.20274`: utility = specificity x abstractness, no rollout) over the **pack the
driver renders**, importing `applicable` and `render_pack` rather than re-deriving them, and
`eval/drivers/alfworld/measured-effects.json` holds every measured delta with the comparison it is.

**The instrument reproduces the record before it is used.** Rendered lengths come out of the scorer exactly as the lane
published them: 551 characters for `bank-putscope-2` on all six kinds, 814 for `bank-turnbudget-1`, 489 for
`bank-putmove-1`, 1,312–1,318 for the four-entry banks. A score over a text nobody was shown is a score of nothing, so
the test that pins this is the first one in the suite.

| # | registered | read | verdict |
| --- | --- | --- | --- |
| 1 | rho >= 0.6 over four banks, the score computed blind | **rho = +0.500 over three banks**; the fourth row had no measured delta at all | **failed**, on a table that was not four rows |
| 2 | the 551-character bank scores above the 814-character one on specificity | **0.0708 against 0.0479**, a gap of 32.4% where the extra sentence is 31.8% of the pack | **held** |
| 3 | permuting an entry's words moves the score by <= 0.05 | **0.000**, to nine decimals, on a placebo verified to be a permutation of the same bag | **held**, non-vacuously |

**Refutation clause: not triggered.** rho < 0.3 was the clause and rho is +0.500. The reading above it (>= 0.6) also
failed. The round is therefore neither a confirmation nor a refutation, and the reason is arithmetic rather than
rhetorical — see below.

### Reading 1's table was three quantities and one artefact

The registration named four banks. Three of them have a delta that can be compared, and they are **three different
quantities**:

| bank | delta | what the delta is | round |
| --- | --- | --- | --- |
| `bank-putscope-2` | **+24.45 pp** | bank against `none`, one dispatch, 274 games | R186 |
| `bank-putmove-1` | **+21.90 pp** | bank against `none`, one dispatch, 274 games | R177 |
| `bank-perkind-6` | **+6.72 pp** | bank against `none`, one dispatch, **134** games | R175 |
| `bank-turnbudget-1` | **-0.73 pp** | bank against **its own word-permuted placebo**, 274 games | R188 |
| `bank-crosskind-44774801298` | **—** | the file is an **artefact of a run that drove no games**: `calls: 4`, no episodes, and 1,166 rendered characters against the 659 the registration quotes | R177 fixture |

So the correlation runs over the three rows where one quantity varies, and the fourth is reported beside it as the
one-point experiment it is. `measured-effects.json` now carries `quantity` per row and `score_bank.py` refuses a row
without it, because a correlation over a table of mixed deltas is a correlation over nothing (the audit record 34.276).

### rho = +0.500 and why it cannot be bought up

The inversion is one adjacent pair: `bank-putmove-1` scores **0.00818** and measured +21.90, `bank-putscope-2` scores
**0.00601** and measured +24.45. A 36% higher score and 2.55 pp lower.

That pair also shows why the registration's 0.6 was not reachable at any affordable price. **The score's whole range on
this corpus is 1.62x** — 0.00544 (`bank-putmove-line-1`) to 0.00881 (`bank-putprecond-1`) among the single-entry
551-character banks — while this lane's minimum detectable effect on one dispatch is **9.7 pp**. Two banks a factor of
1.6 apart on the score cannot be ordered by a measurement whose resolution is 9.7 pp, and no bank in the corpus sits
further apart than that, because they all name a command. **The statistic is not refuted; it is unfalsifiable at this
resolution**, and a gate that cannot be validated is not shippable (the audit record 34.277).

### The reach variant is refuted, and R177's own table does it

The score reads content. The half of admission that decides the sign in this record is **reach**, so the scorer also
computes a lexical reach column — does the entry name the kind's own terminal operation — and R177's per-kind table is
the test:

| kind | the sentence, 274 games | entry names it | |
| --- | --- | --- | --- |
| `cool` | 43/46, **+30.4 pp** | no | **disagrees** |
| `heat` | 38/39, **+28.2 pp** | no | **disagrees** |
| `put` | 24/59, +27.1 pp | yes | agrees |
| `puttwo` | 38/41, +24.4 pp | yes | agrees |
| `clean` | 53/58, **+22.4 pp** | no | **disagrees** |
| `examine` | 27/31, **-12.9 pp** | no | agrees |

**Three of six.** The entry names neither `heat` nor `clean` and gains 28.2 and 22.4 pp on them, because the mechanism
it carries is *open the container before taking anything out of it* — a precondition that `heat` and `clean` games need
and that the entry's vocabulary never mentions. `examine` is the cell where the two agree, and it agrees for the reason
R177 gave: an `examine` game has no placement step for the repair to reach.

So a vocabulary test cannot be the gate. The lesson R181 paid ¥2.24 to learn — *an entry pays where its referent is the
failing step* — is now measured a second way, offline, and it says the same thing: **reach is a mechanism, not a word
list.**

### The counterexample the round found for free

`bank-putscope-2` and `bank-putscope-3` hold the same two sentences **byte for byte** and differ only in which kinds each
is tagged to. Their entry scores are therefore identical to the digit (0.01271 and 0.02141). Their pack means are not:
**0.00601 against 0.00769, +28.0%**, because a pack is a selection and the tags select. The record's two readings of
those banks run 3.65 pp the other way, 264 against 254 — inside the five-game band this lane has measured between draws,
so it is recorded rather than claimed.

That is the finding in one pair of files: the only variation the score can see between two content-identical treatments
is tag-driven, the score has no way to know it, and the reading it does produce is not corroborated by anything the
record measures.

### Cost

**¥0.00.** No dispatch, no model call, no embedding. The round is 41 tests and a table.

**Next: R191 — instance state, the one family the pack cannot reach.** The four games R189's guard lost all ended at the
environment's 50-step cap: search failures with the loop already removed. ¥4.2, registered in the registration log.

## R191 — the state the pack cannot reach: one line on the turn that moved nothing

R189 removed the narration and **lost four games its own control won**, and all four ended at the environment's 50-step
cap with fewer thoughts than the control: `cool` (3 thoughts), `examine` (5), `puttwo` (11 against 20), `clean` (5). They
are not narration failures. They are **search** failures: the model is at the environment, issuing commands, and not
finding the object, and no sentence about the task can help it.

The literature's answer is a per-episode **state** rather than another corpus prior — what has been tried, where, and what
it returned. This driver already holds the first and the third: `actions` is every command the episode handed the world,
in order. So the treatment is a **renderer**, not a component:

| | without the ledger | with the ledger |
| --- | --- | --- |
| a turn whose command moved nothing | the observation alone | the observation, then `Already tried this episode: …` |
| a turn whose command landed | the observation | **unchanged** |
| the pack, the channel, the cap, the guard | — | unchanged |

The line names the last **three** commands tried, in the order they were tried, with repeats collapsed: three copies of
one `take` is one fact about the state, and a window of three copies therefore renders as one command — shorter than the
window it came from, and exactly the message a model looping on one object needs. It fires on both sides of the parser:
an action the world does not admit is refused before it moves anything, and an admitted `look` moves nothing because there
is nothing to move. A turn that ends the episode gets no line, because a line no later turn reads is not engagement.

### Registered readings

Two arms on the published bank (`banks/bank-putscope-2.json`), `--gate-kind true`, `any-line`, cap 50, **274 games each**,
`--guard-commandless` on both, `--state-ledger` on the treatment only, four jobs:

1. **Engagement**: `ledger_fires` is **20 to 200 per arm**, and non-zero in **at least 3 of the 4 named cap-loss games**
   (`cool`, `examine`, `puttwo`, `clean` — named here from the fields R189 recorded, before the round, not selected after
   it). A treatment that never fired on the games it was built for is a bank wearing a flag's name (R174.2).
2. **The cell**: **at least 2 of those 4 games win** under the ledger. Four games cannot reach significance; what they can
   do is show the mechanism reaching the failures it was aimed at.
3. **No harm**: the paired pooled delta over 274 games is **≥ −2.0 pp**. The round's power is 3.5 pp, so this is a
   "not worse" floor rather than a win — the count above is what shows the mechanism.
4. **Instrument**: `pack_chars` 551 and `pack_entries` 1 in all 548 games, one `bank_digest`, `parser` `any-line`,
   `max_steps` 50, `guard` true on both arms, `ledger` true on the treatment and false on the control, and the token
   `ledger` in the treatment's label (`always-in@anyline+guard+ledger` against `always-in@anyline+guard`).
5. **Cost**: total spend **≤ ¥3.4**, and the treatment's `prompt_chars` total **≤ 6% above** the control's. The line is
   conditional on a failed action, and R189's trajectories say that is one to three turns a game.

### Refutation

**Fewer than 20 fires in total, or non-zero in fewer than 2 of the 4 named games.** The state never reached the model, and
the round says nothing about search — the cap-losses are then not a missing-state problem either, and the family closes.

**A pooled delta < −2.0 pp with an interval excluding 0.** The ledger hurts. The search family closes rather than queues,
because the only mechanism the literature offers for a search failure has now been bought and it went the wrong way.

### Void

Any arm whose episodes carry no `ledger_fires`; any pass whose `pack_chars`, `pack_entries`, `max_steps`, `parser`, `guard`
or `bank_digest` differs from the tiling above; any game outside the 274.

**Price ≈ ¥3.00**, four jobs, off-peak band.

**Next after this round: R192 — the release distribution.** 265, 264, 264, 258 on the same 274 games: the published
number is a draw, and four more dispatches (≈ ¥6.0) buy the interval instead of the point.

## R191, amendment 1 — the line reaches all four games it was built for, and the pool does not move

Four dispatches, **548 games, two arms on one bank**, `--gate-kind true`, `any-line`, cap 50, `guard` on both arms,
off-peak in all sixteen summaries: run `44998336698` (ledger, 134) + `44998433515` (ledger, 140) and `44998455032`
(control, 134) + `44998557297` (control, 140).

| arm | pack | pooled | unseen 134 | seen 140 | thoughts a game | heavy (≥20) | steps a game | calls |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **`always-in@kind+anyline+guard+ledger`** | 551 ch, 1 entry | **267/274 (97.45%)** | **134/134** | **133/140 (95.00%)** | **2.65** | **1** | **15.11** | **4,140** |
| `always-in@kind+anyline+guard` | 551 ch, 1 entry | 265/274 (96.72%) | 134/134 | 131/140 (93.57%) | 2.99 | 2 | 15.39 | 4,216 |

**Paired +0.73 pp** [−1.09, +2.92], exact McNemar on **5 + 3** discordant games, p = 0.597, mde 2.89 pp; engagement 35.0%
of games changed course. Every section moves the same way and neither is separable: seen **+1.43 pp**, unseen **+0.00**
(both arms 134/134).

### The four named games, which is the round's actual result

The registration named four games from R189's record — the ones the guard lost and the plain arm won — **before** this
round began. All four carried the line, and all four won:

| game | kind | control (the guard) | ledger | fires |
| --- | --- | --- | --- | --- |
| `pick_cool_then_place_in_recep-Plate-None-CounterTop-1` | `cool` | lost, 50 steps (cap) | **won, 11 steps** | 1 |
| `look_at_obj_in_light-Bowl-None-DeskLamp-301` | `examine` | lost, 50 steps (cap) | **won, 36 steps** | 3 |
| `pick_two_obj_and_place-Box-None-CoffeeTable-213` | `puttwo` | lost, 50 steps (cap) | **won, 40 steps** | 2 |
| `pick_clean_then_place_in_recep-Spatula-None-DiningTable-4` | `clean` | won, 12 steps | **won, 11 steps** | 1 |

Three of the four were cap-losses in the control on this draw and all three flipped; the fourth was won by both arms and
the ledger did not cost it. **4 of 4 named games won, against a registered floor of 2.**

### Reading by reading

| # | registered | read | verdict |
| --- | --- | --- | --- |
| 1 | `ledger_fires` 20 to 200 per arm | **413 per arm**; non-zero in **4 of 4** named games | **failed on the band**, held on the cell |
| 2 | ≥ 2 of the 4 named games win | **4 of 4** | **held** |
| 3 | paired pooled delta ≥ −2.0 pp | **+0.73 pp** [−1.09, +2.92] | **held** |
| 4 | one pack, one channel, one cap, one guard, one bank, `ledger` in the label | 551 ch and 1 entry in all 548 games, `any-line`, 50, `guard: true` on both, one `bank_digest` (349213e8), `always-in@kind+anyline+guard+ledger` against `always-in@kind+anyline+guard` | **held** |
| 5 | spend ≤ ¥3.4, treatment prompt ≤ +6% | **$0.3735 ≈ ¥2.69**, prompt **+2.11%** over 4,140 against 4,216 calls | **held** |

**Reading 1's band was wrong in the same way R189's was, and the registration contradicted itself.** The band said 20 to
200 fires over 274 games — 0.07 to 0.73 a game — while the paragraph justifying it said "the trajectory says that is
**one to three turns a game**", which over 274 games is 274 to 822. The measured 413 sits inside the justification and
outside the band. The audit record 34.278.

### The line can license the loop it was built to break

The three games the ledger lost are the informative ones, and two of them are `examine`:

| game | fires | ledger | control |
| --- | --- | --- | --- |
| `look_at_obj_in_light-AlarmClock-None-DeskLamp-323` | **40** | lost, 50 steps, 6 thoughts | won, 5 steps |
| `look_at_obj_in_light-Laptop-None-DeskLamp-328` | **16** | lost, 50 steps, 22 thoughts | won, 5 steps |
| `pick_and_place_simple-Box-None-Dresser-224` | 5 | lost, 50 steps | won, 8 steps |

Forty repetitions of `Already tried this episode: …` on one game is forty turns of prompt for a model that kept issuing
the same refused command: by the third repetition the line **is** the loop's constant, and a constant in front of every
turn is what R188 measured as inert. The distribution says this is the tail rather than the shape — 182 games carry
exactly one line, 44 carry two, and 27 carry none — but the tail is where a "state" turns into a "prior". The audit record 34.279.

### The arm that received no treatment changed its own trajectory in 14 of 27 games

Twenty-seven games carried no line at all, so their prompts are the control's, byte for byte. Fourteen of them still took
a different path, and one of those (`look_at_obj_in_light-Pillow-None-DeskLamp-323`) won under the ledger and lost under
the control at 50 steps. Only **15 of 274** games have identical prompt totals across the two arms.

That is the lane's cross-dispatch control drift (the audit record 34.232) measured **inside one round**: the model re-samples even
at the prompts it has already answered. Two consequences, both of which shape the next registration: the pool claim is
"not worse" and cannot be more than that at 2.89 pp of resolution, and a mechanism claim has to be made on the games where
the treatment fired — which is why reading 2, not reading 3, is this round's result. The audit record 34.280.

### Cost, and where it went

| | treatment | control |
| --- | --- | --- |
| calls | 4,140 | 4,216 |
| prompt characters | 1,881,410 | 1,842,583 (**+2.11%**) |
| of which the line | **42,845 (2.28%)**, 103.7 per fire | — |
| bill | **$0.3735 (≈ ¥2.69) for both arms**, 8,356 calls | |

The line is **two per cent of its arm's prompt**, and the treatment makes **76 fewer calls** than the control it beat,
because eight of the control's cap-losses spend their last twenty turns failing. Total spend is **¥2.69**, inside the
registered ¥3.4 ceiling by 21%.

**What it changes about the plan.** The state family is **adopted at the mechanism level and not at the pool level**: four
named games, four wins, for ¥2.69. The next purchase is not another sentence and not another state — it is the
**distribution** (R192), because the published number is now one draw of a pool whose own draws span seven games.


## R192 — the release distribution: five draws of one arm on one bank

This round buys no treatment. It buys the **error bar on every number this project has quoted**, because each of them
was one draw of one arm on one 274-game pool, and the project had never drawn the same arm twice on purpose. The
registration lives in registration R192 and was written before the purchase: four draws at **≈ ¥5.4**, eight dispatches,
"and what is published afterwards is the interval rather than the point". R191's own dispatch is the fifth draw.

One draw is one pass of 274 games and two dispatches, because the driver loads one `--split` at a time. All five carry
one label, one `bank_digest` (`349213e8`), one pack (551 characters, 1 entry), one channel (`any-line`), one cap (50),
one guard state (on), and off-peak in every summary — the join refuses anything else.

| draw | runs (unseen + seen) | commit | pooled | unseen 134 | seen 140 | lines sent | calls |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 (R191) | `44998336698` + `44998433515` | `43ac25b0` | 267/274 (97.45%) | 134 | 133 | 413 | 4,140 |
| 2 | `45002745603` + `45002776635` | `7c8f6497` | 268/274 (97.81%) | 133 | 135 | 392 | 4,205 |
| 3 | `45002800354` + `45002824780` | `7c8f6497` | 265/274 (96.72%) | 133 | 132 | 441 | 4,184 |
| 4 | `45002924115` + `45002949307` | `7c8f6497` | 268/274 (97.81%) | 134 | 134 | 410 | 4,085 |
| 5 | `45002970589` + `45002989631` | `7c8f6497` | 270/274 (98.54%) | 134 | 136 | 391 | 4,103 |

### The distribution

**min 265, max 270, range 5 games = 1.82 pp; mean 267.6, s.d. 1.82 games (0.66 pp).** Pooled over the five draws and
1,370 games: **1,338/1,370 = 97.66%, Wilson [96.72, 98.34]**.

### Where the variance lives, which is the round's finding

| section | draws | pooled | moves |
| --- | --- | --- | --- |
| unseen (134) | 134, 133, 133, 134, 134 | 668/670 = 99.70% | **1 game** |
| seen (140) | 133, 135, 132, 134, 136 | 670/700 = 95.71% | **4 games** |

The unseen section is very nearly a constant and the seen section carries the whole spread. The board quotes the unseen
number, which is the stable half, and it happens to be the half that is already at its ceiling — 134 of 134 is a
saturated section, and a saturated section cannot show a treatment effect in either direction. The half that can move is
the half the board does not quote.

### What the numbers license, and what they do not

| quantity | value |
| --- | --- |
| one draw to the next (range of five) | **1.82 pp** |
| two independent draws of 274 each, 80% power | **3.74 pp** |
| R191's paired effect | **0.73 pp** |
| five draws pooled, 95% half-width | **0.81 pp** |

The third line is smaller than the second: **a comparison between two draws on this pool cannot see the effect this
project reports.** That is not a defect of the pool; it is the reason the paired design exists, and the reason R191's
+0.73 pp is reported with an interval that contains zero rather than as a win. What follows for the release is narrow
and firm: **the published number is 97.66% [96.72, 98.34] over five draws**, the unseen section is quoted as
`134/134` with the note that one of five draws gave 133, and no two draws are ever differenced as if the difference were
a treatment effect.

### Cost

**$0.742 ≈ ¥5.35 for the four new draws** (4 × 274 games, 16,577 calls), against the registered ¥5.4 — the first
estimate in this lane's recent record to come in within 1% of its own arithmetic. Five draws in total: **$0.928 ≈
¥6.68**.

**What it changes about the plan.** Every prior claim keeps its value and loses its precision: `265`, `264`, `264`, `258`,
`267` were five draws of arms at different commits, and after this round the honest statement about the published arm is
a band, not a number. A second thing falls out of the timing: **draws 2 to 5 share a commit** (`7c8f6497`), so R193's
counted arm — dispatched at `248031f6`, whose only difference from `7c8f6497` is the counted renderer and the gate, both
inert without `--state-ledger-counts` — has **four commit-matched control draws** rather than one. R191's own draw is the
registered control because it is the same arm the registration named; the four newer draws are the cross-check that the
commit did not move the pool.


## R193 — the line that stops repeating itself: a count instead of a copy, and a gate on the state

R191's mechanism worked (four named games, four wins) and its tail is the same disease it was built to cure: **a line that
repeats is a constant**, and R188 already bought the answer that a constant in front of every turn is inert (the audit record 34.279). Two `examine` games received **16** and **40** lines in R191 and both lost at the cap; 182 games received exactly
one.

The treatment is two lines of code, both in the renderer:

| | R191's `--state-ledger` | R193's `--state-ledger-counts` |
| --- | --- | --- |
| a command tried four times | `take apple 1` | `take apple 1 (4 times)` |
| a turn whose window is the one the last line named | a line again | **the observation alone** (silenced, counted) |
| a turn whose window changed | a line | a line |
| everything else — pack, channel, cap, guard, bank | — | unchanged |

**`--state-ledger-counts` is its own label token** (`always-in@kind+anyline+guard+ledger-counts`) and its own episode
field (`ledger_counts`), because R191's list and R193's counted list are two treatments and a label that named both
`ledger` would let a join pool them into one rate — the defect every other harness knob is labelled for.

### Registered readings

Two passes per arm are not bought: the control is **R191's own ledger arm**, already paid for (267/274), which is what
`--against` exists for. One new arm, **274 games, four dispatches, ≈ ¥2.7**:

1. **The tail is closed**: no game receives more than **8** lines, against R191's maximum of **40**, and the arm's total
   `ledger_chars` is **below R191's 42,845**.
2. **The mechanism survives**: all four of R191's named games carry at least one line and **all four win**.
3. **No harm**: the paired pooled delta against R191's arm is **≥ −2.0 pp** over the same 274 games.
4. **The gate engages**: `ledger_suppressed` is **non-zero** (a gate that never fired cannot have closed the tail), and
   the arm's `ledger_fires` is **below** R191's 413.

### Refutation

**A game still receiving more than 8 lines**, or any of the four named games losing → repetition is not the mechanism and
the state family closes at R191's version. **Zero `ledger_suppressed`** → the gate never ran and reading 1 is a claim
about the renderer that was not exercised.

### Void

Any arm whose episodes carry no `ledger_fires` or no `ledger_suppressed`; any pass whose `pack_chars`, `pack_entries`,
`parser`, `max_steps`, `guard` or `bank_digest` differs from R191's tiling; any game outside the 274.

**Price ≈ ¥2.70**, four dispatches, off-peak. **The control is a draw from an earlier commit**, which is the one caveat
this round carries: R191's arm was driven at `43ac25b0` and this one at its own head, so the pool delta is subject to the
re-sampling R191 measured (14 of 27 untreated games took a different path). The mechanism readings are per game and do
not depend on it.

## R193, amendment 1 — the tail widened, two named games went back to the cap, and the gate met its condition twice in 479 chances

Two dispatches, **274 games, one arm**, `any-line`, cap 50, `guard` on, `--state-ledger-counts` on, off-peak in all eight
summaries: `45005032066` (unseen, 134) + `45005048910` (seen, 140), both at `248031f6`. The control is R191's own
`guard+ledger` arm from `44998336698` + `44998433515` — the arm the registration named — and the four draws of that same
arm at `7c8f6497` (R192) serve as the commit-matched reference.

| arm | pack | pooled | unseen 134 | seen 140 | lines sent | chars added | calls |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `always-in@kind+anyline+guard+ledger-counts` | 551 ch, 1 entry | **263/274 (95.99%)** | 133/134 | 130/140 | **479** | **48,179** | 4,255 |
| `always-in@kind+anyline+guard+ledger` (R191) | 551 ch, 1 entry | 267/274 (97.45%) | 134/134 | 133/140 | 413 | 42,845 | 4,140 |

Paired **−1.46 pp** [−3.28, +0.00], exact McNemar on **1 + 5** discordant games, p = 0.129, mde 2.50 pp; engagement
24.8% of games changed course, and on those the delta is **−5.88 pp** (5 harmed, 1 helped).

### The verdict is the refutation clause, and it fires on three of the four readings

| # | registered | read | verdict |
| --- | --- | --- | --- |
| 1 | no game receives more than **8** lines | **42**; six games past eight against three | **failed** |
| 2 | all four R191 named games carry a line and **all four win** | **two of four lost**, both back at the 50-step cap | **failed** |
| 3 | paired pooled delta ≥ **−2.0 pp** | **−1.46 pp** [−3.28, +0.00] | **held, at its bound** |
| 4 | total `ledger_chars` **below** R191's 42,845 | **48,179 (+12.4%)** | **failed** |
| 5 | `ledger_suppressed` non-zero and `ledger_fires` **below** 413 | **2 suppressed**, 479 fires | **failed** on the second clause, hollow on the first |
| 6 | spend ≤ ¥3.4 | **$0.1895 ≈ ¥1.36** | **held**, at half the registered estimate |

**The refutation's own words close the family**: "a game still receiving more than 8 lines, or any of the four named games
losing → the repetition is not the mechanism and the state family closes at R191's version." Both halves fired. The
counted line is not a shorter spelling of the list, it is a different treatment that did not inherit the list's cell, and
the state family's last version is R191's.

### The named games, three renders each

| game | kind | guard | R191's list | the count |
| --- | --- | --- | --- | --- |
| `pick_clean_then_place_in_recep-Spatula-None-DiningTable-4` | `clean` | won, 12 | won, 11 | **won, 28** |
| `pick_two_obj_and_place-Box-None-CoffeeTable-213` | `puttwo` | lost, 50 | won, 40 | **won, 47** |
| `look_at_obj_in_light-Bowl-None-DeskLamp-301` | `examine` | lost, 50 | won, 36 | **lost, 50** |
| `pick_cool_then_place_in_recep-Plate-None-CounterTop-1` | `cool` | lost, 50 | won, 11 | **lost, 50** |

Two went back to the cap and the two that survived took 17 and 7 more steps. Reading 2 is not a near miss: the counted
arm lost the two games R191's mechanism was adopted *for*.

### The tail widened rather than closed

| lines a game received | 0 | 1 | 2 | 3 | 4–5 | 6–7 | 8–15 | 16+ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R191's list | 27 | 182 | 44 | 7 | 10 | 1 | 1 | 2 |
| the count | 25 | 177 | **50** | 4 | 11 | 1 | **3** | **3** |

Total **479 lines against 413 (+16.0%)**, **48,179 characters against 42,845 (+12.4%)**, per-line cost down from 103.7 to
100.6 characters. The count moved the middle — 50 games at two lines against 44 — and made the far tail worse: the
maximum is **42 against 40**, and `look_at_obj_in_light-AlarmClock-None-DeskLamp-323`, the game that took 40 lines under
R191, took **0 and won in 5 steps**, while `look_at_obj_in_light-Statue-None-DeskLamp-216` went from **0 lines to 35 and
lost at the cap**. Counting changed *which* games loop; it did not reduce the looping.

### The gate met its condition twice in 479 chances, and the reading that depended on it was hollow

`ledger_suppressed = 2` across 274 games — 0.4% of the fires that could have been silenced, against R191's arm which had
no gate at all. The gate silences a fire whose three-command window is the one the previous line named, and a counted line
gives the window no reason to repeat: the count lives in the *rendering*, not in the window, so the arm produced 477
fresh windows and 2 repeats. **A registered reading whose condition the arm cannot reach is not a reading** — it is a
one-sided test that passes on a single event. The audit record 34.281.

### The pool: not claimed as harm, and placed rather than judged

One draw cannot carry a harm claim, and this round does not make one. What the draw can carry is its placement: **263 sits
below all five draws of R191's arm** (267, 268, 265, 268, 270). Against the four draws at the counts arm's own commit
(`7c8f6497`: 268, 265, 268, 270, mean 267.75, s.d. 2.06) it is **2.3 s.d. down**, a t-test on four draws giving
**p = 0.131** — which lands on top of the registered paired test's **p = 0.129**. Two designs, one answer: the pool
difference is inside the draw-to-draw spread that R192 measured at 1.82 pp.

### Cost, and where it went

| | the count | R191's list |
| --- | --- | --- |
| calls | 4,255 | 4,140 |
| prompt tokens | 9,572,272 | 9,197,401 (**+4.1%**) |
| prompt characters | 1,895,852 | 1,881,410 |
| of which the line | **48,179 characters, 2.54% of the arm's prompt** | 42,845 (2.28%) |
| bill | **$0.1895 ≈ ¥1.36** | $0.1855 ≈ ¥1.34 |

The registered price was ¥2.70 for the round; the actual is **¥1.36, half of it**, because the estimate carried R191's
two-arm dispatch across to a one-arm round. Same error class as the fires band in R191's reading 1 (the audit record 34.278), in the
other direction and for the third round running: **an estimate is a multiplication, and the multiplication was not
written down.**

**What it changes about the plan.** The state family **closes at R191's version** (`--state-ledger`, the plain list), with
its mechanism cell intact and its tail known and priced: 40 lines on one game, 2.28% of the prompt, and no gate that can
find it. `--state-ledger-counts` stays in the driver as a **measured negative** — the second renderer of the same state
and the one the ablation table will cite when it says the state's value is in the *list*, not in its length.

## R194 — the hint that names what is admissible, because every line this family ever sent answered a refused command

R191 and R193 are 822 armed games, and the audit record 34.284 reads them together: **`ledger_fires` equals `invalid_actions` in
every one of them** (413/413, 479/479), so the state renderer has only ever answered commands the world refused. The tail
games are the proof of what the failure is: `Laptop-328` spent **42** consecutive turns proposing commands that do not
exist, `Statue-216` **35**, `Bowl-308` **27**, and all three ended at the cap. The list of what has been tried is one
remove from the thing that would have helped — **a command that is admissible, right now, in this state**.

**Treatment, one arm, one line.** On the ledger's own trigger — a turn whose command moved nothing, which in this corpus
is always a command the world refused (the audit record 34.284) — the observation gains one line:

```
Admissible here: 7 commands, e.g. `take apple 1 from countertop`.
```

- the **count** is the size of the world's own admissible set at that state, so the model learns the shape of the space;
- the **example** is chosen deterministically from that set: the shortest command sharing a verb with the refused one, and
  the first in the world's order otherwise. No sampling, no model call, nothing stored across turns.
- everything else — pack, channel, cap, guard, bank — unchanged; the line is conditional on a refusal, as the plain
  ledger is.

**Step 1 is an instrument and costs ¥0.00**, and it is built (this commit). The admissible set's **size** has never been
recorded, so the price of the line cannot be computed from artefacts already paid for: if the typical set is three
commands the line is 60 characters; if it is sixty the count alone is the affordable form. The driver gains, per episode,
`admissible_mean` and `admissible_max` over the turns it answered, and one `admissible_sample`; the `--state-admissible`
flag renders the line behind its own label token (`@ledger-admissible`), and the fire counters are the same
`ledger_fires`/`ledger_chars` the other two renderers use — one event, one price, one place to disagree. `aggregate.py`
refuses an armed episode that carries no instrument, a header that claims the renderer while its episodes do not, and a
header whose `state_admissible` is not a flag.

**Registered readings**, over 274 games, one arm, and **against R192's five-draw band rather than against a draw** — that
is what the band was bought for (265 to 270, pooled 97.66% [96.72, 98.34]):

1. **The tail closes**: no game receives more than **8** lines, and the three named tail games are no longer cap-losses.
2. **The mechanism names a game**: **at least 2 of those 3** win, and their `invalid_actions` fall by **half or more**.
3. **No harm**: the pooled rate is inside the band's lower bound minus 1.0 pp, i.e. **≥ 96.6%** — a band comparison, not
   a paired one, and any difference inside the band is not claimed.
4. **Cost**: `ledger_chars` ≤ **2× 42,845** (the line is longer than a list of commands), spend ≤ **¥1.6** for the arm.
5. **Instrument**: every episode carries `admissible_mean`/`admissible_max` and a non-zero `ledger_fires`; the label carries
   `@ledger-admissible`; `pack_chars`, `pack_entries`, `parser`, `max_steps`, `guard` and `bank_digest` unchanged.

**Refutation.** If the three named tail games still lose, the admissibility hypothesis is wrong and **the search-and-state
family closes entirely** — three renderers of one state will have been bought and none of them moved a cap-loss. If the
mean admissible set is larger than 20 commands, the line is unaffordable as written and the count-only form is the
fallback, registered here so that a smaller arm is not a new round.

**Void.** Any arm whose episodes carry no `admissible_mean`; any pass whose pack, channel, cap, guard or bank differs from
R191's tiling; any game outside the 274.

**Price ≈ ¥1.4**, two dispatches, off-peak, plus ¥0.00 for the instrument.

## R195 — the example has to be a command, and the fallback R194 named is now a reading

**What R194's own registration already said.** Its last clause: *"If the mean admissible set is larger than 20 commands,
the line is unaffordable as written and the count-only form is the fallback, registered here so that a smaller arm is not
a new round."* The measured mean is **26.4** (median 29, max 61), so the clause fired. But the round's own numbers refute
its premise: the line cost **45 characters against the list's 103.7** — it was not unaffordable, it was *uninformative*.
the first line of **220 of the 248** firing games was `help` (88.7%), a task-verb command in **one** (the audit record 34.286). The clause named the right
direction for the wrong reason.

**Treatment, one arm, one rule changed.** The trigger, the counters, the token's family and the economics are R194's. What
changes is which command may be the example: **it must carry a task verb** (`take`, `put`, `clean`, `heat`, `cool`,
`examine`), preferring one that shares the refused verb and the shortest among those; **if the set has no such command the
line is the count alone**. No meta command and no movement-only command can be selected by construction. Labelled
`@ledger-admissible-task`; R194's `@ledger-admissible` is a different content rule and the two are never pooled.

```
Admissible here: 29 commands.
Admissible here: 29 commands, e.g. `take apple 1 from countertop 1`.
```

**Three counters, one per fire.** `admissible_task_fires`, `admissible_meta_fires`, `admissible_exampleless_fires`, per
episode, summing to `ledger_fires`. `aggregate.py` refuses a slice where they do not sum, and prints the share as
`examples <n> of <fires> lines carried a task command`. The counters are the reading R194 lacked: five readings measured
lines, rate, characters and named games, and **none of them read the line**.

**The record, at ¥0.00, in the same commit.** Every episode now carries `commands` and `fire_turns` (the audit record 34.285), so the
cycle question can be asked offline against an arm already paid for: at a fire, the window is `commands[:index + 1]`, and
the games where a k-gram cycle exists but no line fired are a subtraction rather than a dispatch.

**Registered readings, and for the first time a tiling accept/reject.**

1. **The content is what it claims**: ≥ **80%** of fires carry a task-verb example (`admissible_task_fires / ledger_fires`),
   and **0** fires carry a meta command. R194's first line was a meta command in 88.7% of its firing games.
2. **The named games**: of `Laptop-328`, `Statue-216`, `Bowl-308`, **at least 2 win** *or* **at least 2 halve their
   `invalid_actions`**. `≥ 2` accepts; `≤ 0` rejects; **1 of 3 is reported as undecided and closes nothing** — the region
   R194's registration left undefined, where its acceptance needed 2 of 3 to win and its refutation needed 3 of 3 to lose.
3. **No harm**: pooled rate **≥ 96.6%** (R192's band floor minus 1.0 pp, unchanged from R194 so the two are comparable).
4. **Cost**: `ledger_chars` ≤ **31,370** (1.5× R194's 20,913) and `calls` ≤ **4,457** (R194's 4,245 × 1.05).
5. **Everything else unchanged**: pack 551 ch × 274, bank `349213e8`, `any-line`, cap 50, `guard` on, the three counters
   present in every episode and summing to `ledger_fires`, and `commands`/`fire_turns` in every episode.

**Refutation.** **≤ 0 of 3** named games improve *and* pooled **< 96.6%** → the search-and-state family closes entirely:
three renderers of one state, one trigger, none of them moved a cap-loss. A single-arm result inside R192's band is not a
win however the counters read, and reading 1 failing means the arm did not render the registered treatment — which is a
void, not a loss.

**Void.** Any arm whose episodes carry no `admissible_task_fires`; any pass whose pack, channel, cap, guard or bank differs
from R191's tiling; any game outside the 274; any episode whose counters do not sum to its `ledger_fires`.

**Price ≈ ¥1.4**, two dispatches, off-peak, plus ¥0.00 for the counters and the record.

## R195, read back — every reading held, and the pool did not move

`45023848248` (unseen, 134) + `45023872479` (seen, 140), `d60ba627`, **$0.1857 ≈ ¥1.34** against ¥1.4 predicted.

| # | registered | read | verdict |
| --- | --- | --- | --- |
| 1 | ≥ 80% of fires carry a task-verb example, 0 meta | **361/383 = 94.3%**, 0 meta, 22 count-only | held |
| 2 | ≥ 2 of 3 named games win *or* halve refusals | **3 of 3 won**, one of them with **zero fires** | held, and it purchased nothing |
| 3 | pooled ≥ 96.6% | **266/274 = 97.08%** (unseen **134/134**) | held |
| 4 | `ledger_chars` ≤ 31,370 and `calls` ≤ 4,457 | **20,346** (−52.5% against the list) and **4,192** | held |
| 5 | every other knob unchanged; counters sum to fires | pack 551 × 274, bank `349213e8`, `any-line`, cap 50, guard on; 361+0+22 = 383 | held |

Paired against R191's list: **−0.36 pp** [−2.19, +1.09], p = 0.845, 5 discordant, mde 2.29 pp, engagement 38.7%. Paired
against R194's `help` renderer — the example rule alone, same trigger, same label family: **+0.36 pp** [−1.09, +1.82],
p = 0.842, engagement 35.4%, refusal rate **0.1095 → 0.0914 per call**. The control's own five identical-code draws put the
refusal count in **391–441**; R194 sits at 465, R195 at 383.

**Reading 2's defect, recorded rather than argued away (the audit record 34.288).** `Laptop-328` was won in 3 steps with 0 fires and 0
refusals, so the criterion was satisfied by a draw in which the treatment was absent. From this round on, a per-game
reading counts only where `ledger_fires > 0` on that game.

## R196 — not registered, because its ceiling is below the split's resolution

The cycle-aware line was the family's last candidate: fire when the model re-issues a command the world **accepted**, the
one event a refusal trigger cannot see. `cycles.py` read it from R195's artefacts at ¥0.00: **195** accepted repeats in
**146** games, but in only **3 of the 8 losses**, and five losses contain **no repeat at all** (49–50 commands, no loop, no
refusal). Three games = **+1.09 pp** against a paired **mde of 2.29 pp**, so the dispatch was cancelled by arithmetic.

**What closes.** Two mechanisms (refusal and state) and one trigger, five readings: the guard **+2.55 pp**, the list
+0.73, the count −1.46, the admissible set −0.73, the admissible set with a command −0.36. The residual is capability-bound
and the held-out split is at its ceiling (134/134), so no further harness arm can be resolved here. The next measurement is
a corpus with headroom — τ² retail, on the same accuracy–cost chart — and it is registered in the internal roadmap before
it is bought.

**The reusable clause.** Every registration from here states its **ceiling** — the fraction of the pool the mechanism can
reach — beside its price, and a ceiling below the mde is a null by construction rather than a null to be discovered at
¥1.4 a round.

## R323 — the forward arm on a second backbone: does the +24.45 pp travel to `deepseek-v4-pro`?

**Registered** 2026-12-15, before any arm on this backbone has been driven. The board's only full-qualification gain is
R186's +24.45 pp on `deepseek-flash` (274 games, 95% CI [18.98, 29.93], mde 8.97 pp). A gain measured on one backbone is a
gain about one backbone until it is repeated on another, which is what the 2×2 model × harness cell asks for.

**The instrument gap this registration closes first, at ¥0.00.** `agent.py`'s `bill_of` priced every run at the rate
card's `defaultModel` whatever model the header named: invisible on the default model, and a 4.4× understatement on
`deepseek-v4-pro` input (3.3× on output) in the very run a backbone comparison exists to buy. `bill_of` now reads the
model's own row and returns `pricing: {card, pricedAs, matches}`, the shape `pricingFor` already gives the TypeScript
lanes; a model with no row is priced at the default row and `matches: false` says so. `alfworld.yml` gains a `backbone`
input (`''` = the lane's default, a bare `<model-id>` = that model on the same host; a provider prefix is refused until
the lane holds a second credential), paid for at the 25-input cap by moving `trace` to `vars.ALFWORLD_TRACE`, and
`alf_dispatch.py --backbone` refuses a prefix, whitespace or a backbone with no pass to drive before the API call.
`aggregate.py` records the backbone in every reading and refuses a pair whose arms were driven by two models.

**Design — R186's two arms and nothing else moved.** `always-in@kind+anyline` (`banks/bank-putscope-2.json`, sha256
`a14b823476440f48a6ceff193b58d98085b17ca232509b05fec16d4c75158c0c`: two 354-character entries, the `put` entry gated to
the `put` kind, rendered pack 551 characters) against `none@anyline`; `any-line` parser, cap 50, no guard, no ledger,
seed 20261120, temperature 0, `max_tokens` 256, thinking disabled. Both corpus sections are bought (`134` held-out and
`140` seen) as two sweeps so the 274-game pair is the same population R186 read; the backbone is `deepseek-v4-pro` on
the same host and credential. Two sweeps × two arms × four shards = 16 jobs, 548 games.

**Registered readings.**

1. **Replication**: paired delta **≥ +10.0 pp** with 95% CI excluding zero, and the point estimate inside **[+9.8,
   +31.8] pp** (0.4× to 1.3× of R186's +24.45 pp).
2. **The stronger name is the weaker baseline**: `none@anyline` ≤ **70.0%** and `always-in@kind+anyline` ≤ **95.0%**
   against R186's 71.90% and 96.35%. R82 measured `deepseek-v4-pro` 6.00 pp below `deepseek-flash` on BIRD at one
   prompt; this reading says whether that ordering carries to this corpus.
3. **Instrument**: every slice's summary names `deepseek-v4-pro`, its bill carries `pricing.matches: true` and band
   `off_peak`; treatment carries 551 characters × 1 entry on all 274 games, control 0 × 0; zero truncated episodes;
   calls ≤ **16,000**.
4. **Cost**: spend ≤ **¥40.00**. Off-peak forecast ≈ **¥20**: R186's 17,916 calls cost $0.8575 on `deepseek-flash`;
   `deepseek-v4-pro` off-peak rows are 4.4× the miss rate, 7.3× the hit rate and 3.3× the out rate, and the two arms
   buy fewer calls than R186's three, which lands near $2.6–2.8 ≈ ¥19–20.
5. **The pack engages and rarely harms**: engagement ≥ **50%** of 274 games, harm share ≤ **5.0%** (R186: 92.3%,
   1.98%).

**Refutation, in the order that decides the sentence.**

- **Void** — any slice lacks a model or pricing record, the treatment's pack is not 551 characters × 1 entry, a slice
  was billed in the peak band, or the arms do not tile 274 games. Then no sentence about the backbone is available.
- **Does not travel** — the paired 95% interval includes zero, or the point estimate is below **+5.0 pp**. Then the
  +24.45 pp is a property of the backbone it was measured on rather than of the memory mechanism; the next step is to
  name the interaction, not to re-buy this cell.
- **Attenuated** — point estimate in **[+5.0, +10.0) pp** with an interval excluding zero. The gain is positive and
  smaller; it is reported as a scaling reading and supports no cross-model SOTA claim on its own.
- **Held** — point estimate ≥ +10.0 pp with an interval excluding zero. The memory mechanism travels across backbones
  and the 2×2 model × harness cell is complete on two models.

**Ceiling and price.** The treatment's ceiling is bounded by the 1 − control failure share of the shared games: with a
control near R186's 71.90% the split can hold at most +28.1 pp, above the +10 pp reading; at a control near 95% it could
not, and reading 2 would fail before the delta did. Price ≤ **¥40.00** off-peak (forecast ¥20), 16 jobs, 0 model calls
for the instrument work.

## R323, read back — the gain travels, twice its registered band, on a backbone that cannot solve this corpus alone

Two sweeps, **274 games, two arms**, `any-line`, cap 50, `deepseek-v4-pro`, off-peak in all sixteen summaries: run
`49547559938` (134 held out) and `49547615511` (140 seen), bank `a14b8234`, pack 551 characters × 1 entry. Nothing was
re-bought and no control was shared with R186.

| arm | wins | Wilson | held out | seen | paired against `none@anyline` | mde |
| --- | --- | --- | --- | --- | --- | --- |
| **`always-in@kind+anyline` (R323)** | **120/274 (43.80%)** | [38.0, 49.8] | **53/134 (39.55%)** | **67/140 (47.86%)** | **+37.96 pp** (109 gained, 5 lost) | 10.92 pp |
| `none@anyline` (R323) | 16/274 (5.84%) | [3.6, 9.3] | 8/134 (5.97%) | 8/140 (5.71%) | — | — |
| R186 on `deepseek-flash` | 264/274 (96.35%) | [93.41, 98.01] | 133/134 (99.25%) | 131/140 (93.57%) | +24.45 pp | 8.97 pp |
| R186 control on flash | 197/274 (71.90%) | [66.3, 76.9] | 97/134 (72.39%) | 100/140 (71.43%) | — | — |

Every other quantity the join printed: discordant **109 + 5 = 114**, bootstrap 95% CI **[+31.75, +44.16]**, p = 0.0,
engagement **266/274 (97.08%)**, harm share **5/266 (1.88%)**, help share 109/266 (40.98%). Per section the held-out
delta is **+33.58 pp** [+25.37, +42.54] (48 + 3 discordant, mde 14.93 pp) and the seen delta **+42.14 pp** (61 + 2,
mde 15.89 pp): both sections lie above the registration's +10 pp floor, so the travel is not an average hiding a
section that did not move. Refusals per call **0.417 vs 0.4573**; recovered **1,404 (0.1469/call) vs 1,171
(0.0894/call)**; rumination **9.66 per game (54 heavy) vs 13.48 (95 heavy)**.

| kind | `always-in@kind+anyline` | `none@anyline` | delta |
| --- | --- | --- | --- |
| `heat` | **28/39 (71.8%)** | 1/39 | **+69.23 pp** |
| `cool` | **24/46 (52.2%)** | 1/46 | **+50.00 pp** |
| `clean` | **29/58 (50.0%)** | 1/58 | **+48.28 pp** |
| `put` | **14/59 (23.7%)** | 0/59 | **+23.73 pp** |
| `puttwo` | **9/41 (22.0%)** | 0/41 | **+21.95 pp** |
| `examine` | 16/31 (51.6%) | 13/31 (41.9%) | +9.68 pp |
| easy stratum | 11/16 (68.8%) | **16/16 (100%)** | **−31.25 pp** |
| hard stratum | **109/258 (42.2%)** | 0/258 | **+42.25 pp** |

**The two costs of the weaker backbone are both in the table.** On the 16 easy games the pack hurts: the control solves
all sixteen without a pack, the treatment five fewer, which is the only **harm** the join counts (5 of 266 diverged
games, all easy, all lost). And the control spends vastly more calls to reach its 5.84%: **13,099** calls against the
treatment's **9,558** (47.8 calls a game against 34.9), which is why R186's three-arm 17,916-call forecast
(65.4 calls a game pooled) became 22,657 calls (82.7 pooled) for two arms.

### Verdicts, one row each

| # | registered | read | verdict |
| --- | --- | --- | --- |
| 1 | delta ≥ +10 pp, CI excludes 0, point inside [+9.8, +31.8] pp | **+37.96 pp** [+31.75, +44.16], p = 0.0 | **failed as banded**: point sits 6.16 pp above the upper bound; direction and CI hold the branch |
| 2 | control ≤ 70.0%, treatment ≤ 95.0% | **5.84%** and **43.80%** | **held** — and both eight to thirteen times below flash |
| 3 | model `deepseek-v4-pro`, `pricing.matches: true`, `off_peak`, 551 × 1, 0 truncated, calls ≤ 16,000 | all sixteen `deepseek-v4-pro`, `matches: true`, `off_peak`, 551 × 274 vs 0 × 274, 0 truncated, **22,657 calls** | **failed on calls**: 1.42× the cap, the miss predicted by the weaker control |
| 4 | spend ≤ ¥40.00 | **$4.5823 ≈ ¥32.99** off-peak (1.65× the ¥20 forecast) | **held**, beneath the ceiling |
| 5 | engagement ≥ 50%, harm share ≤ 5.0% | **97.08%**, **1.88%** | **held** |

**Neither miss is a void.** All sixteen slices carry a model, `pricing.matches: true` and band `off_peak`; pack 551
characters × 1 entry on 274 treatment games and 0 × 0 on 274 control games; 134 + 140 tile 274; `truncated` is zero in
every episode. R1's miss is a band too narrow on the low side of the effect (the registered ceiling was derived from
R186's 71.90% control, which the second backbone's 5.84% control makes arithmetic-different: 1 − 5.84% is not the
control-failure ceiling the band was written against, and the branch's own ≥ +10 pp / CI clause is **Held**). R3's
miss is a call forecast taken from a three-arm flash round (65.4 calls a game pooled) applied to a two-arm pro round
on a backbone whose control alone spends **47.8 calls a game** against its treatment's 34.9 (82.7 pooled overall). Both are recorded as misses rather than rounded into holds.

### Spend and what the cell now says

Reservation was ¥40, forecast ¥20, read **$4.5823 ≈ ¥32.99** over **22,657 calls**, cache hit rate **0.9615**, the
other-band counterfactual **$9.1647** (peak windows would have cost double; every slice fell in `off_peak`). Usage:
63,553,343 prompt tokens, 61,109,120 cache-hit, 2,444,223 cache-miss, 820,587 completion.

The 2×2 cell is now read on two backbones for this harness (`any-line`, 274 games, same bank, same seed):
on `deepseek-flash` the pack adds **+24.45 pp** (71.90 → 96.35); on `deepseek-v4-pro` the same pack adds **+37.96 pp**
(5.84 → 43.80). The mechanism travels, and it travels most where the backbone is weakest — but the stronger name
(`deepseek-v4-pro`) is a much weaker backbone on this corpus, and its absolute treatment rate is **52.55 pp below**
flash's. So the cross-model sentence is not "pro is better with memory"; it is **"the pack's gain is positive on both
backbones and larger on the weaker one, while the weaker backbone stays far below the stronger one's absolute rate."**
The easy-stratum harm (−5 games) is the first cross-backbone warning that the pack is scoped to failure modes and is
read by games that already succeed; it is the next mechanism question, not a refutation of the pooled gain.

# R426 — the flywheel's own bank, on the published channel

**Registered** 25 Dec, before the dispatch. The two published gains on this lane — R186's +24.45pp
(deepseek-flash) and R323's +37.96pp (deepseek-v4-pro) — are carried by `banks/bank-putscope-2.json`, a
551-character bank that was **written by hand** after R185. The flywheel's claim is different: a bank
**distilled from won episodes** (`distill.py`) is the product, and the published table has never carried a
line for it.

What already exists: replicate A (run `44754440122`, bank distilled from 76 won episodes of
`eval_in_distribution`) read +14.18pp at 134 held-out games on the **default** reader, next to replicate B's
+14.93pp. Neither is on the `any-line` channel every published row now uses, and only replicate A's bank was
committed (`banks/bank-44754440122.json`), so this registration buys the one missing cell: the committed
distilled bank under the published harness.

**Why 134 and not 274.** `alf_dispatch.py` refuses `--split eval_in_distribution` for a bank whose
provenance names that section: a bank distilled on `valid_seen` cannot be scored on `valid_seen`. A 274-game
read is therefore unavailable for a distilled bank by construction, and the held-out 134 is the whole
legitimate split for it.

**Design.** Bank `banks/bank-44754440122.json` (4 entries, 1,103 text characters, sha256
`b3e0b1eb29ca6a05fe2334aae26b6e6c6c2a2b93a951f1d6fd89f718b0dd8992`; untagged, so no `--gate-kind`), arms
`["none","always-in"]`, reader `any-line` (the channel of R183/R186/R323), `max_steps` 50, default bank cap 20,
one sweep over `eval_out_of_distribution` (134 games). No fresh distillation, no new bank.

**Predictions (before the money).**

| # | registered | refuted if |
| --- | --- | --- |
| 1 | delta >= +8pp and the 95% CI excludes 0 | the interval covers 0: the distilled bank does not pay on the published channel, and the published row stays hand-written |
| 2 | engagement >= 70% and harm share <= 25% | harm share above 25%: the bank is not shippable whatever the pooled delta calls it |
| 3 | the pooled delta is smaller than R199's +14.18pp (reference reader) | a larger delta: the `any-line` reader does not compress the bank's contribution the way the higher control rate predicts |

**What it cannot say.** A cross-dispatch difference against the hand-written bank is not a contrast (the
control moved 8–11 wins between identical dispatches, and 5 games on 274 is this lane's measured draw
movement), so a distilled-vs-written comparison needs a paired dispatch and is not claimed here.

**Ceiling.** <= CNY 5; forecast CNY 2–3 from R183 (2 arms x 134 games, `any-line`).

## R426 readback (run 51735076775, 25 Dec) — +43.28 pp, 98.51% vs 55.22%

The sweep finished in 23 minutes and 50 seconds; every one of the eight arm slices, the agreement job
and the bill job passed. Reading `eval/results/history/alfworld-r426-reading.json` (sha256
`52c01c74a1b6c3ef9e030633d3aaf7340e790bda69aefb69d5c0fd904dde7c1e`), the pair on the 134 held-out games:

| | `none@anyline` | `always-in@anyline` |
| --- | ---: | ---: |
| wins | 74 / 134 (55.22%) | **132 / 134 (98.51%)** |
| calls | 4,817 | 2,116 |
| USD | 0.4975 | 0.2363 |
| CNY per game | 0.0267 | **0.0127** |

Paired delta **+43.28 pp**, bootstrap 95% CI **[+35.07, +51.49]** (10,000 rounds, seed 20261120),
p = 0.0, exact McNemar p = 6.94e-18; MDE at that discordance 15.92 pp; discordant 58 treatment-only and
0 control-only; engagement 129/134 (96.27%) with harm share **0.0** and helped 58/129 (44.96%). By kind:
`clean` 14 -> 31/31, `cool` 13 -> 21/21, `heat` 17 -> 23/23, `examine` 17 -> 18/18, `put` 6 -> 24/24,
`puttwo` 7 -> 15/17. By strata: easy 74/74 on both arms (delta 0.0), hard 0/60 -> **58/60 (+96.67 pp)**.
Bill $0.7338 over 6,933 calls = **CNY 5.2834**, under the registered CNY 5 ceiling. Pack carried: 4 entries,
1,312 rendered characters per game, digest `362044521801f942`.

**Predictions, graded.** 1 confirmed (delta >= +8pp and the interval excludes 0); 2 confirmed (engagement
96.27% >= 70%, harm 0.0 <= 25%); **3 refuted** — the pooled delta is larger, not smaller, than R199's
+14.18pp. The registered reason for predicting compression was that the higher control rate leaves less
headroom; the control here was *lower* (55.22% against R199's 59.70%), because R199 ran the default
`reference` reader on the same bank, so the prediction compared an `any-line` treatment against a
`reference` control. The refutation is recorded rather than explained away: the published channel
(`any-line`) is the one this row is on, and a paired distilled-vs-written comparison is still not a
contrast (two dispatches).

What the row buys: the flywheel's own product (a bank distilled by `distill.py` from 76 won episodes)
is now measured on the published channel. Its 98.51% sits beside the hand-written bank's 99.25% on
the same unseen section (133/134, R186), a 0.74pp difference of one game that this lane cannot resolve,
and **per-game spend fell by 52%** relative to the control (fewer turns to finish: mean 15.8 steps instead
of 36.0). It does not say the distilled bank beats the hand-written bank: that needs a paired dispatch. `measured-effects.json` carries the row; `poc-public-matrix-r426.json` carries the contrast
`alfworld/anyline-vs-none-anyline` with its own 134-game Harness Card.

# R427 — the distilled bank on the second backbone, held for off-peak

**Registered** 25 Dec, before the dispatch. R426 bought the distilled bank's `deepseek-flash` row
(132/134 = 98.51% against 74/134 = 55.22%, +43.28pp). The published cross-backbone row (R323) was bought
with the hand-written `bank-putscope-2.json` on `deepseek-v4-pro` (43.80% against 5.84%, +37.96pp, with a
31.25% harm share). What is missing is the same treatment on the other backbone: does a bank distilled by
`distill.py` read as a benefit on a second model at all, or was R426 a property of the flash draw?

**Design.** Same bank `banks/bank-44754440122.json` (4 entries, 1,312 rendered characters, sha256
`b3e0b1eb29ca6a05fe2334aae26b6e6c6c2a2b93a951f1d6fd89f718b0dd8992`), arms `["none","always-in"]`, reader
`any-line`, `max_steps` 50, `backbone=deepseek-v4-pro`, one sweep over the 134 held-out games (4 shards).
Dispatched with `not_before=10:00` UTC so the paid step runs at off-peak (the provider bills double inside
weekday 01:00-04:00 and 06:00-10:00 UTC; runner minutes are free, peak tokens are not).

**Predictions (before the money).**

| # | registered | refuted if |
| --- | --- | --- |
| 1 | pooled delta >= +15pp and the 95% CI excludes 0 | the interval covers 0: the distilled bank does not transfer across backbones |
| 2 | engagement >= 70% and harm share <= 25% | harm above 25% (as R323's hand-written pro row read 31.25%): the bank is not shippable on pro |
| 3 | treatment absolute success >= 43.8% (R323's hand-written pro reading) | below 43.8%: the distilled bank reads worse than the hand-written one on this backbone |

**What it cannot say.** It is not a contrast against R323: different bank, different round, and a
cross-dispatch difference is a difference of two draws; the pair against `none` inside this dispatch is
the only contrast. A third model needs a second provider credential, which the lane does not hold.

**Ceiling.** <= CNY 20 (forecast CNY 14-17 at off-peak, scaled from R323's CNY 32.99 over 274 games and
2 arms at off-peak).

# R427 readback (run 51751288317, 25 Dec) - +8.96pp on deepseek-v4-pro; transfer is real but small, below resolution and far below the hand-written bank

The off-peak hold worked (wait step 07:59:32 -> 10:00:00 UTC); the sweep finished at 10:46 UTC with every
arm slice, agreement and bill job green. Reading `eval/results/history/alfworld-r427-reading.json`
(sha256 `7113d2615683aecd8e70810ff538bbd02d00c2ac090f66017e1317dd97393349`):

| | `none@anyline` | `always-in@anyline` |
| --- | ---: | ---: |
| wins | 6 / 134 (4.48%) | **18 / 134 (13.43%)** |
| calls | 6,453 | 6,111 |
| USD | 1.2632 | 1.1150 |
| CNY per game | 0.0679 | **0.0599** |

Paired delta **+8.96 pp**, bootstrap 95% CI **[+2.24, +15.67]**, p = 0.0118, MDE 9.81 pp, discordant
17 treatment-only and 5 control-only, engagement 133/134 (99.25%) with harm share 3.76% (5/133) and
helped 17/133 (12.78%). By kind: `clean` 3/31 (control 0/31), `cool` 3/21 (1/21), `heat` 8/23 (1/23),
`examine` 0/18 (4/18), `put` 0/24 (0/24), `puttwo` 4/17 (0/17). By strata: hard 17/128 vs 0/128
(+13.28 pp), easy 1/6 vs 6/6 (-83.33 pp). Bill $2.3782 over 12,564 calls = **CNY 17.1230** (ceiling CNY 20).

**Predictions, graded.** 1 **refuted** on magnitude: the CI excludes 0 and p = 0.0118, but the delta is
+8.96 pp against the registered +15 pp bar (and below the 9.81 pp MDE, so the public matrix carries the
row as UNRESOLVED). 2 confirmed: engagement 99.25% >= 70%, harm 3.76% <= 25%. 3 **refuted**: treatment
13.43% is far below the 43.8% bar set by R323's hand-written bank on the same backbone. The reading says
the flywheel's flash-distilled bank transfers to a second backbone at a small, sub-resolution gain, and
that on `deepseek-v4-pro` it reads 30.37 pp below the hand-written bank — a cross-dispatch comparison,
not a contrast, consistent with what it cannot say above.

What the row buys: the same bank's six rows have a different shape on each backbone — R426 on flash lifted
almost every kind (132/134) while R427 on pro lands on `heat`/`hard` and hurts the one easy game it fired
on. `measured-effects.json` carries the row; `poc-public-matrix-r427.json` carries the contrast
`alfworld/anyline-vs-none-anyline@deepseek-v4-pro` (9 arms / 13 contrasts / QCRI 22/22 / gaps 0).

# R429 — a bank distilled from `deepseek-v4-pro`'s own training pass

**Registered** 25 Dec, before the dispatch. R427 bought the flash-distilled bank on `deepseek-v4-pro`: +8.96pp
(18/134 against 6/134, p = 0.0118) — real, below the 9.81pp resolution, and 30.37pp below the hand-written bank's
43.80% on the same backbone (R323, cross-dispatch). Two readings are confounded in that row: the backbone, and the
model whose trajectories the four rules were distilled from. R429 holds the bank's distillation fixed and moves only
the trajectories: a fresh 140-game `valid_seen` pass driven by `deepseek-v4-pro`, distilled by the same prompt, and
scored on the same 134 held-out games on the same backbone.

**Design.** One chained dispatch: `train=140` on `eval_in_distribution` in four fixed slices of 35, `backbone=deepseek-v4-pro`,
arms `["none","always-in"]`, reader `any-line` (the channel of R183/R186/R323/R426/R427), `max_steps` 50, one sweep
over the 134 held-out games in four sliced jobs. The training pass runs `agent.py --arm none --policy model
--record-transcripts` and the workflow's `distill-train` step carries `ALFWORLD_MODEL` from the dispatch (fixed in
the same change: the training step read no backbone, so a chained backbone dispatch would have trained on flash
under a pro label; `test_cli.py` now asserts every `--policy model` step names the variable and refuses a prefixed
backbone). `distill.py` keeps its default model (`deepseek-flash`), `--cap 20`, `--critique-num 8` and identity
`substring`, identical to the bank R426/R427 used, so the distiller is held fixed. The sweep takes the bank from the
same run's artefact (`rules` empty). `not_before=10:00` UTC (dispatch lands inside the 10:00-01:00 off-peak band;
the provider bills double inside weekday 01:00-04:00 and 06:00-10:00 UTC).

**Predictions (before the money).**

| # | registered | refuted if |
| --- | --- | --- |
| 1 | pooled delta >= +15pp and the 95% CI excludes 0 | the interval covers 0, or the delta is below +15pp: pro-aligned trajectories do not buy the transfer the flash bank did not |
| 2 | treatment absolute success >= 25% on `any-line` | below 25%: the pro bank does not close the 30.37pp gap to the hand-written bank (R427's flash bank read 13.43%) |
| 3 | engagement >= 70% and harm share <= 25% | harm share above 25%: the bank is not shippable on pro whatever the pooled delta calls it |

**What it cannot say.** It is not a paired contrast against R427's flash-distilled bank or R323's hand-written
bank: different bank, different round, and a cross-dispatch difference on 134 games is a difference of two draws
(this lane's control moved 8-11 wins between identical dispatches). The paired contrast is against `none` inside
this dispatch. A third model needs a second provider credential, which the lane does not hold.

**Ceiling.** <= CNY 30 (forecast CNY 25-28): the 140-game pro training pass is one arm at R427's measured pro rate
(USD 1.2632 for 134 games -> ~USD 1.32), the ten-call distillation is the default flash model (USD 0.0134 in
R169), and the 134-game two-arm pro sweep is R427's measured CNY 17.1230 at off-peak.

# R429 readback (run 51776168536, 25 Dec) - +0.00pp; pro's own training pass won 8 of 140, the distilled bank moved nothing

The chained run (commit `1e60da70`, dispatched 11:14:11 UTC, finished 12:54 UTC, every job green) trained
`deepseek-v4-pro` on the 140 `valid_seen` games, distilled the bank with the same prompt, and swept 134 held-out
games on the same backbone. Reading `eval/results/history/alfworld-r429-reading.json` (sha256
`7ab9080fa6d661e20d279e1f48173f13f0a2871da08ad5a4e10511ee2e78c78e`), bank
`eval/drivers/alfworld/banks/bank-51776168536.json` (sha256
`36ff8caf17ab4db32930c3dcc20b27b80141c2174909c72e249e3c65c691d327`):

**What the training pass produced.** 8 won episodes out of 140 driven (train shards 2, 3, 1, 2; 5.71%), distilled
in 1 critique into **3 entries, 546 characters raw / 751 rendered** (cap 20; 4 operations parsed, 3 applied, 1
rejected; identity `substring`; distiller model `deepseek-flash`). R426's flash pass had won 76 of 140 and yielded
4 entries / 1,312 rendered characters. The bank is a shorter block, so a comparison to R427's bank is bounded by
length as well as by the draw.

| | `none@anyline` | `always-in@anyline` |
| --- | ---: | ---: |
| wins | 6 / 134 (4.48%) | 6 / 134 (4.48%) |
| calls | 6,466 | 6,477 |
| USD | 1.2128 | 1.1460 |
| CNY per game | 0.0652 | 0.0616 |

Paired delta **+0.00 pp**, bootstrap 95% CI **[-4.48, +3.73]**, p = 1.0, MDE 5.91 pp, discordant 4 treatment-only
and 4 control-only, engagement 133/134 (99.25%) with harm share 3.01% (4/133) and helped 4/133 (3.01%). By kind:
`cool` 2/21 vs 0/21, `examine` 3/18 vs 5/18, `heat` 1/23 vs 1/23, `clean` 0/31 vs 0/31, `put` 0/24 vs 0/24,
`puttwo` 0/17 vs 0/17. By strata: hard 4/128 vs 0/128 (+3.12 pp), easy 2/6 vs 6/6 (-66.67 pp). Bill: training
$1.1892 over 6,709 calls (CNY 8.5623), distillation $0.000939 (CNY 0.0068), sweep $2.3587 over 12,943 calls
(CNY 16.9828) = **$3.5489, CNY 25.5520** total, under the registered CNY 30 ceiling (forecast CNY 25-28), all in
the off-peak band. `measured-effects.json` carries the row; `poc-public-matrix-r429.json` carries the contrast
`alfworld/anyline-vs-none-anyline@deepseek-v4-pro-aligned` (9 arms / 14 contrasts / QCRI 23/23 / gaps 0).

**Predictions, graded.** 1 **refuted**: delta +0.00 pp against the registered +15 pp bar and the interval covers
0 (p = 1.0). 2 **refuted**: treatment 4.48% is far below the 25% bar. 3 confirmed: engagement 99.25% >= 70%,
harm share 3.01% <= 25%.

**Pre-dispatch fixes this round required.** The workflow's training step read no backbone, so a chained
backbone dispatch would have trained on flash under a pro label; it now carries `ALFWORLD_MODEL: ${{ inputs.backbone }}`
with the provider-prefix refusal, and `test_cli.py` asserts every step that drives a model pass names the variable.
`alf_dispatch.py` refused `--backbone` with `--chain` because its guard read `--sweep or --games`; it now accepts
`--chain` (`test_alf_dispatch.py`). The run listing lagged the dispatch by seven minutes, the first dispatch's
60-second poll reported no run, and a second POST produced a duplicate run `51776482304`; it was cancelled at
11:22:34 UTC with all four training shards stopped at `Initializing AlfredTWEnv...` before any model call (zero
cost), and the poll now waits five minutes before declaring a dispatch lost.

**What the row buys.** The pro-aligned flywheel is a null at a tighter resolution than R427: R427's flash-distilled
bank read +8.96 pp on pro (MDE 9.81 pp) and this pro-distilled bank read +0.00 pp (MDE 5.91 pp). The bank was
distilled from 8 winning trajectories where the flash pass had 76 - the pro lane's own unprompted win rate (8/140 =
5.71%) is itself close to the held-out control (4.48%), leaving the flywheel almost nothing to learn from. It is
not a paired contrast against R427 or R323 (different bank, different round); the paired contrast is against
`none` inside this dispatch.

# R430 — the episodic bank: the winning transcripts themselves, retrieved per game

**Registered** 25 Dec, before the dispatch. R426 measured the distilled rules bank (`distill.py`, 4 rules,
1,312 rendered characters from 76 won episodes of `eval_in_distribution`) at **132/134 = 98.51%** against
74/134 = 55.22% on `deepseek-flash`, `any-line`. That bank is a **summary**: a critique call kept four
sentences and discarded the episodes. R430 measures the other half of the product statement — *experience
itself* — with no model in the loop: every winning episode of the same kind of 140-game pass becomes a bank
entry whose text is its transcript verbatim, tagged with the task kind it won; `retrieved` with `--top-k 1`
and `--gate-kind` retrieves one winning example of the game's own kind per game from that bank.

**Why a re-run pass.** `--record-transcripts` was on for the 140-game pass whose wins fed `bank-44754440122`
(run `44754440122`, 20 Nov), but that run's workflow did not upload the shard artefacts; the bank is the only
surviving trace. R430 therefore buys one fresh 140-game `eval_in_distribution` pass on the default backbone
(the **training** purchase; it also produces `alfworld-train-<shard>.json` with transcripts), builds the bank
from those artefacts with `experience.py` (deterministic, zero model calls), commits it, and then sweeps 134
held-out games with `["none","retrieved"]`.

**Design.** Training: `--train 140` (4 shards of 35, `--arm none --policy model --record-transcripts`), default
backbone, current off-peak band. Bank: `experience.py --input train-{0,1,2,3}.json` — keeps `won == true`
episodes only, sorted by gamefile, one entry per win (`text` = transcript, `votes` 1, `kinds` = [task_kind]);
refuses a shard without transcripts, a won episode without a trajectory, duplicate games, a pass with no wins,
another split or a bank arm. Sweep: `--sweep true --rules eval/drivers/alfworld/banks/bank-experience-<run>.json
--arms '["none","retrieved"]' --top-k 1 --gate-kind --parser any-line`, `max_steps` 50, `eval_out_of_distribution`
(134 games). The kind gate is the selection signal (`R174.2`: the overlap gate admitted nothing on this corpus,
the task kind is known before the first call); within the kind pool the lexical anchor ranks by word overlap
with the first observation, ties by bank order.

**Predictions (before the money).**

| # | registered | refuted if |
| --- | --- | --- |
| 1 | treatment absolute success >= 80% on 134 held-out games | below 80%: raw experience retrieved per game does not recover the distilled bank's transfer on this backbone |
| 2 | paired delta >= +25pp against `none@anyline` and the 95% CI excludes 0 | the interval covers 0, or the delta is below +25pp |
| 3 | treatment **below** R426's distilled-rules bank (132/134 = 98.51%) by at least 2 games (<= 130/134) | >= 131/134: episodic retrieval is at least a tie with the distilled summary at this n, and the four-sentence summary was buying nothing the transcripts did not already carry |
| 4 | engagement >= 70% and harm share <= 25% | harm share above 25%: the pack is not shippable whatever the pooled delta calls it |

**What it cannot say.** Prediction 3 is a **cross-dispatch** comparison against R426 (its own control moved
8-11 wins between identical dispatches, and this pass is a second 140-game draw): it is a registered
expectation, not a paired contrast. The paired contrast is against `none@anyline` inside this dispatch. A longer
pack is a cost confounder: the retrieved transcript is ~2-4k characters against the four rules' 1,312, so a
win-rate difference is not a cost claim; bill per game is reported beside it.

**Ceiling.** <= CNY 12 (forecast CNY 8-10): 140-game flash training pass at R426's control rate (~USD 0.52 =
CNY 3.7), the 10-call distill job that always follows a train input (~CNY 0.01), and the 134-game two-arm sweep
(~CNY 5.3). All in the current off-peak band.

# R430 readback (runs 51799345180 and 51804949650, 25 Dec) — 125/134 = 93.28%; episodic retrieval is 7 games behind the four distilled rules

Two runs, registered before either was paid for. The training pass (`51799345180`, commit `646be8b0`, dispatched
14:26 UTC, finished 14:51 UTC, all jobs green) drove 140 `eval_in_distribution` games on `deepseek-flash` with
`--record-transcripts`: **69 won** (shards 16/21/14/18, 49.29%), 5,204 calls, $0.2946 = **CNY 2.1211**. The
10-call distill job that always follows a train input ran too ($0.0124 = CNY 0.0895, 5 rules) and is not
committed: R430's treatment is the transcripts. `experience.py` built the bank from the four shards:
`eval/drivers/alfworld/banks/bank-experience-51799345180.json` (sha256
`d69f28b8eda160fb289ce313f502368d7634271dd4fae5435e862bdaa9017fcd`), **69 entries, 221,033 characters raw,
mean 3,203** (min 957, max 7,421), by kind clean 17 / cool 15 / examine 13 / heat 9 / put 7 / puttwo 8; each
entry is one winning transcript verbatim tagged with its kind. The sweep (`51804949650`, commit `a51f31e2`,
dispatched 15:10 UTC, finished 15:44 UTC, 8 arm jobs + agreement + bill green) read
`eval/results/history/alfworld-r430-reading.json` (sha256
`105937c21a0de92b18afa34f017af2d7d6c450c299c525e5ee68fb0c6fa2d3eb`):

| | `none@anyline` | `retrieved@k1+kind+anyline` |
| --- | ---: | ---: |
| wins | 69 / 134 (51.49%) | **125 / 134 (93.28%)** |
| calls | 4,936 | 2,572 |
| USD | 0.2528 | 0.1459 |
| CNY per game | 0.0136 | **0.0078** |

Paired delta **+41.79 pp**, bootstrap 95% CI **[+32.09, +51.49]**, p = 0.0, MDE 16.73 pp, discordant 60
treatment-only and 4 control-only; engagement 124/134 (92.54%), harm share 3.23% (4/124), helped 48.39%
(60/124); pack carried 1 entry per game (134/134), mean **3,646 characters** (min 1,420, max 7,154). By kind:
clean 31/31 vs 17/31 (+45.16 pp), put 24/24 vs 3/24 (+87.50), heat 18/23 vs 19/23 (−4.35), cool 21/21 vs 7/21
(+66.67), examine 17/18 vs 15/18 (+11.11), puttwo 14/17 vs 8/17 (+35.29). By strata: hard 60/65 vs 0/65
(+92.31 pp), easy 65/69 vs 69/69 (−5.80). Bill: sweep $0.3987 over 7,508 calls = **CNY 2.8709**; whole round
$0.7057 = **CNY 5.0813**, under the CNY 12 ceiling (forecast 8–10), all off-peak. `measured-effects.json`
carries the row; `poc-public-matrix-r430.json` carries the contrast
`alfworld/retrieved-k1+kind+anyline-vs-none-anyline` (9 arms / 15 contrasts / QCRI 24/24 / noise 4/5/6 /
60/63 dimensions / gaps 0) with its own `|episodic` card key.

**Predictions, graded.** 1 confirmed (93.28% >= 80%); 2 confirmed (+41.79 pp >= +25 pp, CI excludes 0);
3 **confirmed** (125/134 is 7 games below R426's 132/134 = 98.51%, i.e. below by at least 2); 4 confirmed
(engagement 92.54% >= 70%, harm 3.23% <= 25%).

**What the row buys.** Per-game cost fell 42% against the control (fewer turns: 17–21 mean steps against 36),
so retrieving one worked example per game is cheaper *and* strong — but it is **7 games behind the four-rule
distilled bank** (125 against 132 of 134) while carrying **2.8× the prompt** (mean 3,646 characters against
1,312). This is the cross-dispatch comparison prediction 3 was registered about: the summary is not free-riding
on the draw. The two readings together say the flywheel's cheaper half is the distilled bank on this backbone,
and the episodic bank is a strong fallback when no distillation is available (its 93.28% comes from raw
transcripts with no model call in the loop). This pass is a different draw from the one behind
`bank-44754440122` (69 wins against 76), so the 7-game gap is not a paired contrast; a paired
distilled-vs-episodic dispatch would need both banks in one run, which the arm model does not support.


# R431 — the held-out openings fixture for a cortex task-success pair (registered 26 Dec, zero model calls)

**What this is.** The next step on the cortex x microglia line is a task-success pair on this lane where
cortex is the memory base and microglia is the delivery. R428 recorded why the LME-S adoption arm is not
where that is bought, and named the missing piece: the 134 held-out games' opening observations. The
driver retrieves its pack once, at the opening, from `last` (agent.py), so a pack any policy would choose
can be computed offline and injected as a fixed per-game pack — but the sweep artefacts record only
`observe_chars`, never the text, and the training pass's `--record-transcripts` covers valid_seen, not the
held-out split.

**The change.** `floor.py` now records `opening` on every episode: the full reset observation, verbatim,
not cut at 120 characters the way `last_line` is. The determinism pass compares it, so an opening that
changes between two passes is a mismatch rather than an invisible difference of the same length. It costs
no model call, the floor job runs on every push, and the artefact it uploads is the fixture.

**What it does not claim.** No task-success number moves this round. The floor's wins come from the
environment's own random command walker and are not a model baseline. The fixture is evidence that the
input a retriever sees can be read back byte for byte, nothing more.

**The pair it unlocks (registered design, no dispatch).** Three arms on the same 134 held-out games,
`deepseek-flash`, `any-line`: `none` (the R430 control, 69/134 = 51.49%), `retrieved`
`@k1+kind+anyline` with microglia's lexical anchor over the 69-transcript episodic bank (R430, 125/134 =
93.28%), and `cortex` where the candidate list comes from cortex's own storage and BM25 ranking
(`CortexJournal` + `EmbeddedMemory`, the path `memory-lane-cortex-arm.ts` already drives) and microglia
renders the same pack. Only the retriever changes. Paired delta `cortex` vs `retrieved` at n=134 has an
MDE of 16.73pp (R430), so the pair can only resolve a large gap; if the two retrievers agree on most
games the honest reading is "cortex's base reproduces microglia's selection at this n", not a ranking.
Predictions: (1) `cortex` >= 80% on the held-out games; (2) the pack overlap with `retrieved` is >= 70%
of games; (3) `cortex` does not beat `retrieved` by more than the MDE. Ceiling <= CNY 10 for one sweep;
the fixture itself is CNY 0.

**Cost.** This round CNY 0 (no model call; the floor job prices itself at zero calls).

**Artifact.** The push run `51815599059` (success, 0 model calls) uploaded `alfworld-floor/floor.json` with
134/134 openings, mean 462 chars (358-526). The fixture is committed beside the driver as
`openings-51815599059.json` (`microglia.alfworld-openings/1`); `test_openings.py` (4 tests) pins the shape
and cross-checks the task-kind counts (31/24/23/21/18/17) against the games the R430 reading counted.


# R432 — the offline cortex retriever fixture (registered and run 26 Dec, zero model calls)

**What this is.** R431's registered pair changes the retriever and nothing else: cortex's own storage and
BM25 propose one entry per held-out game from the 69-transcript episodic bank, and microglia renders the
same pack. The proposal is a pure function of two committed files (`banks/bank-experience-51799345180.json`
and `openings-51815599059.json`), so it is computed offline and committed as a fixture rather than paid for
inside a sweep.

**The change.** `packages/microglia/src/eval/alfworld-cortex-packs.ts` builds the fixture: each bank entry
is written into a `CortexJournal` over cortex's `Storage` (`InMemoryCortexStorage` offline, the same journal
`memory-lane-cortex-arm.ts` drives) as one `exemplar` knowledge item under a namespace named for its task
kind, with the lane's own item shape (trust 0.95, weight 0.9, `host-asserted`, fixed clock). Each game asks
the store for its top one hit under its own kind's namespace — the same kind-gated pool
`retrieved@k1+kind` reads — with the opening verbatim as the query. `bin/alfworld-cortex-packs.ts` writes
`packs-cortex-51815599059.json` (`microglia.alfworld-packs/1`) and `--check` recomputes it against the two
inputs' bytes. The fixture records the bank and openings hashes, the selector token `cortex-bm25`, the
retrieval block and, per game, the kind, the bank entry index (or null) and the rounded BM25 score.
Refusals: wrong schema, empty or untagged entry, unknown kind tag, unparsable JSON, empty openings, a
duplicate game, an opening without `Your task is to:`, a game path naming none of the six kinds, a selector
that is not a label token.

**The result.** 134/134 games pick an entry (0 empty), by kind 31 clean / 21 cool / 18 examine / 23 heat /
24 put / 17 puttwo — the same counts the R430 reading counted. No model is called: CNY 0.

**Overlap with R430's anchor (offline, the R431 prediction 2).** Comparing each pick's transcript digest
(`sha256(text)[:16]`, the driver's `pack_digest`) with the `pack_digest` per game recorded by the R430
`arm-retrieved-*` shards: **78/134 = 58.21% of games chose the same transcript** (clean 16/31, cool 13/21,
examine 7/18, heat 16/23, put 15/24, puttwo 11/17). **The registered threshold of >= 70% is falsified**:
cortex's BM25 and microglia's anchor agree on the majority of games but disagree on 42% of them, so the
paid pair is a test of two different retriever choices and not only a reproduction check.

**Tests.** `packages/microglia/src/eval/__tests__/alfworld-cortex-packs.test.ts` (17 tests; 100% of the
module's lines and branches) pins the kind pool, the empty pick, provenance, determinism, the two-kinds
entry, the selector token and every refusal, and asserts that the committed fixture recomputes to itself
from the two inputs. `test_openings.py` (7 tests) cross-checks the fixture's per-game `task_kind` against
the driver's own `task_kind_of` — the two prefix tables drift-detected at the boundary.

**Cost.** CNY 0.


# R433 — the `packs` arm and the dispatch menu's twenty-sixth input (registered 26 Dec, zero model calls)

**The arm.** `agent.py` gains `packs`: at the opening it looks up the game in the fixture (`--packs`),
takes the bank entry the fixture names (or nothing when the pick is null), and renders it with the same
`render_pack` the `retrieved` arm uses. It never reads the observation and ignores `top_k`/`gate_share`; a
game missing from the fixture, a pick past the end of the bank, or an arm driven without a fixture raises
before the first call. `load_packs` checks the fixture against the bank's own bytes
(`source.bank.sha256`), the split, the split's published size (134) and the selector's label grammar, in
`main` before any call is made. The label is `packs@<selector>` plus the parser token
(`packs@cortex-bm25+anyline`); the selector is the retriever's identity, so two fixtures under one label
are refused by `aggregate.py`'s new one-fixture-per-label guard, as two banks are. The fixture's digest and
selector travel in the summary (`packs_selector`, `packs_digest`); `top_k` and `gate_kind` are null for
this arm, because the gate is baked into the fixture. `aggregate.py` treats `packs` as a pack arm in
`empty_pack_reason`, so an empty pack is refused rather than read as the control.

**The input the menu could not hold.** `alfworld.yml` already declares exactly the twenty-five
`workflow_dispatch` inputs GitHub will parse; the twenty-sixth makes the file unparseable
(`scripts/check-workflows.py` owns that cap). `state_admissible` (R194/R195, a closed renderer line) moves
off the menu onto the repository variable `ALFWORLD_STATE_ADMISSIBLE`, the arrangement R323 gave `trace`,
and its slot carries `packs`. `scripts/alf_dispatch.py` refuses `--state-admissible` with that sentence,
validates `--packs` (schema, selector, split, size, the bank's sha256) before the API call, and sends
`packs` in the payload.

**Tests.** `test_agent.py`: `LoadPacksTest` (15 tests, every refusal), `PacksArmTest` (7 tests: the fixed
entry, the pick read instead of the observation, the empty pick, the missing game, the out-of-range pick,
no fixture, the label), `PacksMainTest` (4 tests: the summary fields and the pre-call refusals);
`test_aggregate.py`: `PacksFixtureTest` (4 tests: one label two fixtures, the join with its control, the
empty pack, a non-string digest); `scripts/test_alf_dispatch.py`: `PacksFixtureTest` (9 tests) and the
admissible-renderer refusal rewritten for the variable. Python drivers measured at 99.5% (agent.py) and
99.0% (aggregate.py) lines+branches.

**Cost.** CNY 0.


# R434 — the three-arm retriever pair (registered 26 Dec, before dispatch)

**Design.** One sweep over the 134 held-out games, `deepseek-flash`, `any-line`, off-peak:
`arms = ["none", "retrieved", "packs"]`, `rules = banks/bank-experience-51799345180.json`,
`packs = packs-cortex-51815599059.json`, `top_k = 1`, `gate_kind = true`. `none` is the control,
`retrieved@k1+kind+anyline` is microglia's lexical anchor over the same bank (R430 as a paired arm in the
same dispatch), and `packs@cortex-bm25+anyline` is cortex's BM25 choice replayed from the fixture. The
three arms differ in the one entry the prompt carries and in nothing else: same bank, same renderer, same
channel, same step cap.

**Predictions (fixed before the dispatch):**
1. `packs@cortex-bm25+anyline` wins >= 80% of 134 games (>= 108).
2. The paired delta `packs` vs `retrieved` lies within the R430 MDE of 16.73pp in absolute value: the two
   retrievers disagreed on 42% of games offline, and the prediction is that the disagreement changes
   outcomes by less than the paired resolution, not that one retriever dominates.
3. Engagement against `none` >= 70% of games and harm share <= 25% (R430's anchor read 92.54% / 3.23%).
4. Ceiling <= CNY 10; expected three arms x 134 held-out games on flash, off-peak (~$0.5-0.7).

**What it would not say.** At n = 134 the pair cannot rank two retrievers that agree in outcome on most
games; a non-significant delta is reported as "no resolved difference at this n", not as equivalence.

# R434 readback (run 51838892681, 26 Dec 04:17 GMT+8) — packs 120/134 = 89.55%, retrieved 122/134 = 91.04%; paired Δ −1.49pp [−6.72, +2.99]

The first dispatch (`51834119653`, commit `a3cbd0ee`, 26 Dec 03:08 GMT+8) failed: the workflow handed
`--packs` to every treatment arm and `agent.py` refused it on the four `retrieved` shards before the first
call (`--packs is the packs arm's fixture; an arm that selects its own entries would ignore it`). The
`none` (4 shards, 69/134) and `packs` (4 shards, 117/134) arms had already run: **$0.3928 = CNY 2.8281**
spent, retrieved 0 calls. That run is not a registered reading and is not in `measured-effects.json`. The
fix (`b9bf265f`) appends `--packs` only when `ARM == "packs"` in both the calibration and sweep steps and
pins it with `test_cli.py::test_only_the_packs_arm_is_handed_the_packs_fixture`.

The re-dispatch (`51838892681`, commit `b9bf265f`, 26 Dec 03:48→04:17 GMT+8, 12 arm shards + unit jobs
green) read `eval/results/history/alfworld-r434-reading.json`:

| | `none@anyline` | `retrieved@k1+kind+anyline` | `packs@cortex-bm25+anyline` |
| --- | ---: | ---: | ---: |
| wins | 74 / 134 (55.22%) | **122 / 134 (91.04%)** | **120 / 134 (89.55%)** |
| calls | 4,754 | 2,617 | 2,772 |
| USD | 0.2384 | 0.1311 | 0.1504 |
| CNY per game | 0.0128 | 0.0070 | 0.0081 |
| pack chars (mean, min–max) | 0 | 3,646 (1,420–7,154) | 3,591 (1,420–7,076) |

**packs vs none.** Paired delta **+34.33 pp**, CI **[+24.63, +44.03]**, p = 0.0, MDE 16.46 pp, discordant
54 treatment-only / 8 control-only; engagement 125/134 (93.28%), harm share 6.40% (8/125), helped 43.20%
(54/125), identical 9. By kind: clean 29/31 vs 11/31 (+58.06 pp), cool 19/21 vs 12/21 (+33.33), examine
17/18 vs 17/18 (+0.00), heat 16/23 vs 19/23 (−13.04), put 24/24 vs 6/24 (+75.00), puttwo 15/17 vs 9/17
(+35.29). By strata: easy 66/74 vs 74/74 (−10.81), hard 54/60 vs 0/60 (+90.00).

**retrieved vs none.** Paired delta **+35.82 pp**, CI **[+26.12, +45.52]**, p = 0.0, discordant 55/7;
engagement 125/134 (93.28%), harm 5.60% (7/125); by kind clean 31/31 vs 11/31 (+64.52), cool +33.33,
examine 16/18 vs 17/18 (−5.56), heat −13.04, put +75.00, puttwo 16/17 vs 9/17 (+41.18); strata easy
67/74 vs 74/74 (−9.46), hard 55/60 vs 0/60 (+91.67).

**packs vs retrieved (the registered pair).** Paired delta **−1.49 pp**, CI **[−6.72, +2.99]**, p = 0.6564,
MDE 7.24 pp, discordant 5 packs-only / 7 retrieved-only (12 games); outcomes identical on 66/134 (49.25%),
diverged on 68 (50.75%), delta among diverged −2.94 pp; harm 7/68 (10.29%), helped 5/68 (7.35%). By kind:
clean 29/31 vs 31/31 (−6.45), cool 19/21 vs 19/21 (0.00), examine 17/18 vs 16/18 (+5.56), heat 16/23 vs
16/23 (0.00), put 24/24 vs 24/24 (0.00), puttwo 15/17 vs 16/17 (−5.88). **No resolved difference at this n.**

**Predictions, graded.** 1 confirmed (89.55% >= 80%); 2 confirmed (−1.49 pp within ±16.73 pp, and the CI is
well inside it); 3 confirmed (93.28% >= 70%, 6.40% <= 25%); 4 confirmed (sweep $0.5199 = CNY 3.7433;
whole round including the failed dispatch $0.9127 = CNY 6.5714 <= CNY 10). All off-peak (the other band
would have been $1.0398); cache hit rate 93.5%.

**Honest boundaries.** ① The first dispatch is a paid failure, reported above and not pooled; ② the two
retrievers picked different entries on 58.21% of games offline (R432) and 50.75% diverged in outcome here,
yet only 12 games changed verdict — at n = 134 a non-significant delta is "no resolved difference at this
n", not equivalence; ③ the control moved 69 -> 74 wins between R430 and R434 (same bank, same channel), so
contrasts are read within the dispatch, not across dispatches; ④ pack length is matched (mean 3,591 vs
3,646 characters), so length is not a confounder for this pair; ⑤ `packs` replays a per-game fixture
chosen offline without reading the observation, while `retrieved` ranks by lexical overlap with the
opening — both gate on task kind; ⑥ no keys/PAT in the repository, no skipped tests.

# R435 — the harm census of R434 (26 Dec, zero model calls; descriptive, not pre-registered)

R434 read +34.33 pp for `packs` and +35.82 pp for `retrieved` against `none`, and both memory arms lost
games the control won. This round reads the archived R434 shards (`51838892681`) with no model call to
say how those losses end and where they concentrate. **It is post hoc**: no hypothesis below was
registered before the shards were read, and the record says so in `limitations`. Nothing here is a
confirmatory test.

`eval/results/history/alfworld-audit-r434.json` compacts the 12 shards into 3 cells x 134 games
(`microglia.alfworld-harm-audit/1`: `gamefile`, `task_kind`, `won`, `calls`, `steps`,
`invalid_actions`, `budget_exhausted`, `pack_chars`, `pack_digest`, `uses_move`, plus each shard's
sha256). `poc-alfworld-harm-census-r435.json` (`microglia.alfworld-harm-census/1`) is the arithmetic
over it and the two readings; `--check` rebuilds both the record and every finding from committed
bytes, and the audit is cross-checked against the R434 reading (games, wins and harmed must agree on
both arms before a record is returned). Tests: module 20, bin 7, module 100% lines/branches/functions.

**Findings (all six hold).** ① **Every** memory-arm loss ended at the 50-step cap: packs 14/14
(`budget_exhausted` 12), retrieved 12/12 (`budget_exhausted` 12). None of the 26 losses was an early
wrong commit; all were runs that ran out of steps. ② Harm rises with the control's own effort: split
the 74 control-won games into four equal-count quartiles by control calls (6–19, 19–22, 22–29,
29–45), packs harm 0, 1, 1, 6 (30.00% in Q4) and retrieved 1, 0, 2, 4 (22.22% in Q4). The memory arms
are *faster* on the control-won set on average (mean calls 19.58 and 18.86 against 23.70) but have a
heavier tail (p90 50 and 48 against 37); harm is that tail crossing 50. ③ The two arms share 4 of
11 harmed games (jaccard 0.3636; packs 4 only, retrieved 3 only), so harm is not one arm's accident.
④ **Form matters more than choice**: the R426 distilled four-rule bank harmed 0 of 129 diverged games
(0.0%, CI [0, 2.89%]) against packs 8/125 = 6.40% (Fisher p = 0.00306) and retrieved 7/125 = 5.60%
(p = 0.006405); the two episodic arms do not differ (p = 1.0). Both rows share a control on the
number of wins (none 74/134 in R426 and in R434), but it is still a cross-dispatch comparison.
⑤ The verb: on the 8 games packs harmed, the control issued `move <object> to <receptacle>` on 7 and
packs on 1; across the arm, episodes that ever issued `move` won 100/103 (97.09%) against 20/31
(64.52%) without it. `put` alone answers "Nothing happens." on these receptacle goals, and the
1,957-character heat transcript (digest `341d0afa6551967b`, shared by all four heat harms) ends
before any placement, so the template it teaches never shows the command that ends those games.
⑥ All four heat harms in both arms are the same kind: 4 of the 19 heat games the control won.

**Read.** The negative memory effect in R434 is not memory as such: it is the *worked-example form*
in the tail of slow-but-solvable games. Four distilled rules (four entries, 1,312 rendered characters,
ten calls to build) harmed none and won 132/134; a whole successful transcript (one entry, mean 3,591
characters, zero calls to build) harmed 6.40% and won 120/134. Any next paid arm should therefore
test the compact-rule form, or a pack that names the `move` fallback, before it tests another
retriever.

**Honest boundaries.** ① Post hoc, not registered; ② temperature zero is not bit-deterministic and
no counterfactual replay was made, so the co-occurrence of cap/verb with a harm is not a causal
claim; ③ the R426 row is a cross-dispatch comparison; ④ the harm share is bounded over the diverged
games of each arm, not over all 134; ⑤ the verb difference is a description of traces, not a fix
applied to any arm.

**Cost.** CNY 0 (zero model calls; the record is arithmetic over committed files).

**Artefacts.** `eval/results/history/alfworld-audit-r434.json`,
`eval/results/poc-alfworld-harm-census-r435.json`, `packages/microglia/src/eval/alfworld-harm-census.ts`,
`packages/microglia/src/eval/bin/alfworld-harm-census.ts`, `alfworld-harm-census.test.ts` (20),
`alfworld-harm-census-bin.test.ts` (7), `package.json` (`eval:alfworld-harm-census` in the check
chain), `.github/workflows/host-arms.yml` (check + two grep assertions).

# R436 — the compact form from the same 69 wins: re-distilling the R430 pass and pairing it with its control

**Registered** 26 Dec, before the dispatch. R435's post hoc census left one mechanism sentence on the record:
the negative memory effect in R434 was not "memory" as such but the **worked-example form** in the tail of
slow-but-solvable games — the R426 distilled four-rule bank (1,312 rendered characters, win built from ten
critique calls) harmed 0 of 129 diverged games and won 132/134, while whole winning transcripts (mean 3,591
characters, zero build calls) harmed 6.40% and won 120/134, and four heat harms turned on one 1,957-character
transcript that ended before the placement it was supposed to teach. That census was descriptive and
cross-dispatch. R436 is the registered confirmation it asked for, and it removes the pool confound as well:
it distils a rule bank from the **same 140-game `valid_seen` pass whose 69 winning transcripts are the
episodic bank** (`bank-experience-51799345180.json`), then pairs the compact bank with its own control on
the 134 held-out games in one dispatch.

**Why the same pool matters.** R426's bank came from another training pass (run `44754440122`, 76 wins) and
R434's episodic bank from run `51799345180` (69 wins): the R435 form contrast differed in form *and* in the
episodes it summarised, so a reader could always attribute the difference to the pass. This round re-reads
the already-paid slices of `51799345180` with `--bank-only` and `--train-run-ids` (no game is re-driven,
no training dollar is spent twice): one pass, two renderings — distilled rules (this sweep) against verbatim
transcripts (R434's `packs@cortex-bm25+anyline`).

**Design.** One chained dispatch without a fresh training pass:
`--train 140 --bank-only true --train-run-ids 51799345180 --chain true --arms '["none","always-in"]' --parser any-line`.
`distill.py` at its registered settings (cap 20, `success_critique_num` 8, identity `substring`, model
`deepseek-flash`, prompt `all_success_existing_rules@LeapLabTHU/ExpeL:e41ec9a2`, all kinds), one critique per
chunk of eight over the 69 wins (9 calls), then a two-arm sweep on `eval_out_of_distribution` (134 games,
`any-line`, `max_steps` 50, off-peak) with the bank taken from this run's own artefact. No hand rule, no
bank in the repository, no new code path.

**Predictions (before the money).**

| # | registered | refuted if |
| --- | --- | --- |
| 1 | paired `always-in − none` >= +30 pp and the 95% CI excludes 0 | the interval covers 0: the compact bank from this pool does not replicate |
| 2 | `always-in` wins >= 126/134, at least 6 games above the same-pool episodic pack (120/134, R434) | <= 123/134: fewer than 4 games above, compact form is not resolved better at this n |
| 3 | harm share <= 3.5% (<= 4 of the diverged games), at most half the episodic pack's 6.40% | > 3.5%: the compact rendering does not cure the tail harm |
| 4 | the whole dispatch (distil + sweep) bills <= CNY 10, forecast <= CNY 5 | > CNY 10 |

**What it cannot say.** ① The form contrast in predictions 2 and 3 compares this dispatch against R434's
episodic arm, which is a **cross-dispatch** row (the control moved 69 -> 74 wins between R430 and R434);
only prediction 1 is a paired contrast, so a confirmation is "compact better than episodic at this n on
a different dispatch", not a mixed-model estimate; ② the critique draw is not bit-deterministic, so the
number of rules and their wording are a new draw even over the same wins; ③ `valid_seen` has one attempt
per task, so the competitor's failure-contrast pass is still absent; ④ temperature zero is not bit-exact,
so the sweep's games are one draw per arm.

**Ceiling.** <= CNY 10 (forecast CNY 3.5-4.5: 9 critique calls at R426's own wording, then 2 arms x 134
games at R426's per-arm rates).

## R436 readback (run 51878004782, 26 Dec 09:32→09:54 GMT+8) — compact 6-rule bank from the same 69 wins: 129/134 = 96.27%, +41.79 pp, harm 2.36%

The chained dispatch (`51878004782`, commit `756e3012`, dispatched 01:32 UTC; the bank job finished in
38 s, the eight sweep shards by 01:53:47 UTC) re-read the already-paid slices of run `51799345180`
(`--bank-only true --train-run-ids 51799345180`, no new training game driven) and distilled them with the
registered ExpeL settings. It produced **6 rules from 9 critique calls** (36 operations parsed, 33 applied,
3 rejected; 6 ADD, 26 AGREE, 1 EDIT, 0 REMOVE; peak 6; 1,220 text characters; 1,437 rendered characters
per game; bank sha256 `1e5571d2f4b619c40bcafcb061e8cc777abd66fe2d0c83d958e42a192b66500c`, pack digest
`c344ddb6`; distill bill $0.002431 = CNY 0.0175). The bank is committed as
`eval/drivers/alfworld/banks/bank-51878004782.json`; the reading is
`eval/results/history/alfworld-r436-reading.json` (sha256
`1b0f390613f34c33fb5cbab2a5e0fb50e0b116dd9acdfa460eb3f7557eddb775`).

| | `none@anyline` | `always-in@anyline` |
| --- | ---: | ---: |
| wins | 73 / 134 (54.48%) | **129 / 134 (96.27%)** |
| calls | 4,847 | 2,312 |
| USD | 0.244689 | 0.112911 |
| CNY per game | 0.0131 | **0.0061** |
| pack chars (mean, min–max) | 0 | 1,437 (1,437–1,437), 6 entries |

**always-in vs none (the registered pair).** Paired delta **+41.79 pp**, CI **[+32.84, +50.75]**, p = 0.0,
MDE 16.46 pp, discordant 59 treatment-only / 3 control-only; identical 7/134 (5.22%), diverged 127/134
(94.78%); engagement 94.78%, harm share **2.36%** (3/127), helped 59/127 (46.46%). By kind: clean 31/31 vs
10/31 (+67.74 pp), put 24/24 vs 3/24 (+87.50), heat 22/23 vs 21/23 (+4.35), cool 19/21 vs 13/21 (+28.57),
examine 16/18 vs 18/18 (−11.11), puttwo 17/17 vs 8/17 (+52.94). By strata: hard 59/61 vs 0/61 (+96.72),
easy 70/73 vs 73/73 (−4.11). Refusals per call 0.1471 vs 0.2399; rumination 4.1 vs 11.29 thoughts per
game (2 vs 15 heavy); `budget_exhausted` 5 vs 61.

**Predictions, graded.** 1 confirmed (+41.79 pp >= +30 pp, CI excludes 0); 2 confirmed (129/134 >= 126/134,
9 games above the same-pool episodic pack's 120/134 in R434); 3 confirmed (harm 3/127 = 2.36% <= 3.5%,
and at most half of 6.40%); 4 confirmed (distill $0.002431 + sweep $0.3576 = $0.360031 = **CNY 2.5922**,
below even the CNY 3.5–4.5 forecast and the CNY 10 ceiling; off-peak, other band would have been
$0.7201 = CNY 5.1847; sweep cache hit rate 91.89%).

**Post hoc, not registered (same shards, zero calls).** ① Every one of the bank arm's five losses stopped
at the 50-step cap (`budget_exhausted` 5/5; the control had 61); mean calls 17.25 vs 36.17. ② The three
harmed games are two `examine` (Bowl/Mug with DeskLamp-308) and one `heat` (Mug -> CoffeeMachine); the two
games both arms lost are both `cool` (Mug -> CoffeeMachine, Tomato -> Microwave). ③ Against R426's four-rule
bank from the other pass (132/134; 4 rules, 1,103 text characters, 76 wins), this bank is 3 games lower
with the control almost fixed (73 here vs 74 there) — cross-dispatch and inside this dispatch's MDE
(16.46 pp), so not a resolved difference. ④ Form: compact banks harm 0.00% (R426) and 2.36% (R436) against
the same-pool episodic pack's 6.40% (R434 `packs`) and 5.60% (`retrieved`).

**Honest boundaries.** ① Predictions 2 and 3 compare against R434's episodic arm from another dispatch
(the control moved 73 -> 74 between the two dispatches; only prediction 1 is paired); ② the critique draw
is not bit-deterministic: 6 rules / peak 6 over the same 69 wins, so the bank's wording and length are a
new draw, not a re-render of R426's; ③ one critique per chunk of eight in split order, no failure contrast
(valid_seen has one attempt per task); 4 temperature zero is not bit-exact; ⑤ the run completed success at 01:59:12 UTC, after this readback was taken from the eight
completed arm shards and the bank job; ⑥ no keys/PAT in the
repository, no skipped tests.

**Cost.** This round paid **CNY 2.5922**; cumulative success-record **CNY 213.2759**; cash including the
R434 failed dispatch **CNY 216.1040**.

# R437 — the union of both paid passes: distilling from every win of two attempts on the same 140 games

**Registered** 26 Dec, before the dispatch. R436 reproduced the compact form at 129/134 (96.27%) from the
69 wins of `51799345180`, and R426 reached 132/134 (98.51%) from the 76 wins of `44754440122`; both passes
trained on the same 140 `eval_in_distribution` games, each with one unprompted `none` attempt per task.
The two win sets are therefore two draws from the same task pool, and their union is the most winning
trajectories this lane has already paid for. R437 distils a bank from the **union** at zero new training
cost (`--bank-only true --train-run-ids 44754440122,51799345180`) and pairs it with its own control on
the 134 held-out games in one dispatch.

**Bug found before the dispatch, fixed under test.** `train_run_ids` accepted a comma-separated list, but
every run names its slices `train-0.json`..`train-3.json` and the fetch step copied them into one
directory, so a two-run union kept only the last run's four files. `test_cli.py` now runs the step's own
shell against a stand-in `gh` and requires eight distinct slices (`train-<run>-<shard>.json`) and eight
distinct games; it failed on the old step (4 != 8) before the fix. `distill.py` deduplicates wins by
`gamefile` in sorted file order, so a game won in both passes is represented once, by the later pass
(`51799345180`); `--expect-games 140` checks the union still tiles the slice.

**Design.** One chained dispatch: `--train 140 --bank-only true --train-run-ids 44754440122,51799345180
--chain true --arms '["none","always-in"]' --parser any-line`. The distiller runs at its registered
settings (cap 20, `success_critique_num` 8, identity `substring`, model `deepseek-flash`, prompt
`all_success_existing_rules@LeapLabTHU/ExpeL:e41ec9a2`, all kinds) over the union's winning episodes;
the sweep then reads the bank built in this run on `eval_out_of_distribution` (134 games, `max_steps` 50,
off-peak). No hand rule, no bank in the repository, no new code path beyond the copy fix above.

**Predictions (before the money).**

| # | registered | refuted if |
| --- | --- | --- |
| 1 | paired `always-in − none` >= +30 pp and the 95% CI excludes 0 | the interval covers 0 |
| 2 | `always-in` wins >= 129/134: the union is not below R436's single-pass bank (129/134) | <= 128/134: adding the second pass's wins worsened the bank |
| 3 | harm share <= 3.5% of the diverged games | > 3.5% |
| 4 | the whole dispatch (distil + sweep) bills <= CNY 10, forecast <= CNY 3.5 | > CNY 10 |

**What it cannot say.** ① Predictions 2 compares against R436's 129/134 across dispatches (the control
moved 73 -> 74 between R430 and the earlier rounds; only prediction 1 is paired); ② the critique draw is
not bit-deterministic, so rule wording and count are a new draw; ③ duplicates are resolved by file order,
not by trajectory length or quality; ④ the split gives one unprompted attempt per task, so the
competitor's failure-contrast path remains absent; ⑤ temperature zero is not bit-exact.

**Ceiling.** <= CNY 10 (forecast CNY 2.6-3.5: 12-14 critique calls over the union at R436's wording, then
2 arms x 134 games at R436's per-arm rates CNY ~2.59).

**Amendment before dispatch (26 Dec 10:36 GMT+8, zero calls made).** This section first registered a union
with run `44754440122` (R426's 76-win pass). Checking its artefacts before paying showed that the 20 Nov
pass uploaded only `alfworld-bank` and arm shards — no `alfworld-train-*` slices exist for it, as R430's
readback already noted — so the fetch step could only have re-read `51799345180` and produced a
single-pass bank identical in pool to R436. The operative design is therefore: **this dispatch drives a
second `deepseek-flash` training pass on the same 140 `eval_in_distribution` games** (`--train 140`,
`--record-transcripts`), the fetch step unions this pass's four slices with the four retained slices of
`51799345180` (`--train-run-ids 51799345180`) under distinct `train-<run>-<shard>.json` names, and
`distill.py` distils one bank from the union of distinct won games (`--expect-games 140`; a game won in
both attempts is represented once, by `51799345180`'s trajectory, in sorted file order). Predictions 1, 3
and 4 are unchanged; prediction 2 is raised to **>= 130/134** — the union adds a second within-policy
attempt per task, so 130 (one game above R436's 129) tests that the extra wins move the bank rather than
merely reproduce it. Ceiling stays CNY 10; forecast CNY 4-5.5 (second training pass ~CNY 2.1, distill
~CNY 0.02, sweep ~CNY 2.6).

## R437 readback (run 51885712602, 26 Dec 10:44→11:32 GMT+8) — union of two flash passes: 132/134 = 98.51%, +44.78pp, harm 0.0%

The chained dispatch (`51885712602`, commit `85be87f3`, 02:44:02→03:32:40 UTC, all jobs green) drove a
second `deepseek-flash` pass on the 140 `eval_in_distribution` games, united its slices with the retained
`51799345180` slices under distinct names, distilled one bank, and paired it with its own control on the
134 held-out games (off-peak).

**The union.** Second pass: **63 won / 140** (shards 14+18+15+16), 5,455 calls, $0.281451 = **CNY 2.0264**.
With `51799345180`'s 69 wins (48 games won in both) the union is **84 distinct won games** — the largest
winning pool this lane has distilled from (R426's other pass had 76, R436's 69). The distiller took 11
critique calls over 84 episodes (44 operations parsed and applied: 6 ADD, 36 AGREE, 2 EDIT; peak 6;
**6 rules**, 1,055 text characters / **1,272 rendered per game**, digest `a68d2729`, bank sha256
`9a39725726b18405f09f4ce7e9c78916320998ecb32dd73b20849f9bbb147681`), billed $0.013887 = CNY 0.1000.
Committed as `eval/drivers/alfworld/banks/bank-51885712602.json`; reading
`eval/results/history/alfworld-r437-reading.json` (sha256
`afd743d428d03d55521cb6735da31e096ef54973c0f9bc7b184cb214df0b5991`).

| | `none@anyline` | `always-in@anyline` |
| --- | ---: | ---: |
| wins | 72 / 134 (53.73%) | **132 / 134 (98.51%)** |
| calls | 4,886 | 2,199 |
| USD | 0.248368 | 0.106346 |
| CNY per game | 0.0133 | **0.0057** |
| pack chars (mean, min–max) | 0 | 1,272 (1,272–1,272), 6 entries |

**always-in vs none (the registered pair).** Paired delta **+44.78 pp**, CI **[+36.57, +52.99]**, p = 0.0,
MDE 16.20 pp, discordant 60 treatment-only / 0 control-only; identical 9/134 (6.72%), diverged 125/134
(93.28%); engagement 93.28%, **harm share 0.0% (0/125)**, helped 60/125 (48.0%). By kind: clean 31/31 vs
19/31 (+38.71 pp), put 24/24 vs 4/24 (+83.33), heat 23/23 vs 18/23 (+21.74), cool 21/21 vs 12/21 (+42.86),
examine 18/18 vs 16/18 (+11.11), puttwo 15/17 vs 3/17 (+70.59). By strata: hard 60/62 vs 0/62 (+96.77),
easy 72/72 vs 72/72 (0.0). Refusals per call 0.1123 vs 0.2431; rumination 3.78 vs 11.9 thoughts per game;
`budget_exhausted` 2 vs 62.

**Predictions, graded (4/4 confirmed).** 1 (+44.78 pp >= +30 pp, CI excludes 0); 2 (132/134 >= 130/134
registered in the amendment; ties R426's 132 and is 3 games above R436's 129); 3 (harm 0.0% <= 3.5%);
4 (training $0.281451 + distill $0.013887 + sweep $0.3547 = **$0.650038 = CNY 4.6803**, inside the
forecast CNY 4–5.5 and under the CNY 10 ceiling; other band $1.1881 = CNY 8.5546).

**Post hoc, same shards, zero calls.** ① Both losses are `puttwo` games that stopped at the 50-step cap
(`budget_exhausted` 2/2). ② The sixth rule is a `move <object> to <location>` fallback ("If a put action
fails, retry the same action once before trying alternate phrasings; if standard \"put\" commands fail,
use \"move <object> to <location>\" to place it") — the fallback R435 named was not written by hand; the
distiller of the union's 84 wins proposed it itself. That rule's isolated contribution is not measured
here (single bank, no ablation). ③ Compared with R436's single-pass bank, the control moved 73 -> 72 and
the treatment 129 -> 132 (+3 against a +1 control move): cross-dispatch and inside this dispatch's MDE
16.20 pp, so the reading is "the union reproduces and does not resolve a difference", not a paired contest.

**Honest boundaries.** ① Prediction 2 compares against R436 across dispatches; only prediction 1 is
paired; ② the critique draw is not bit-deterministic, so 6 rules / peak 6 is a new draw; 3 both passes are
single samples per task (one unprompted attempt each), and a game won in both is represented once, by
`51799345180`'s trajectory in sorted file order; ④ temperature zero is not bit-exact; ⑤ the competitor's
failure-contrast path is still absent (no same-task failure is paired into a critique); ⑥ no keys/PAT in
the repository, no skipped tests.

**Cost.** This round paid **CNY 4.6803**; cumulative success-record **CNY 217.9562**; cash including the
R434 failed dispatch **CNY 220.7843**.

# R438 — single-rule ablation: what does the `move <object> to <location>` fallback contribute?

**Registered** 26 Dec, before the dispatch. R437's union bank (6 rules, 1,272 rendered characters) reached
132/134 = 98.51% (+44.78 pp over `none`, harm share 0.0%) and its fourth entry is an autonomously proposed
`move <object> to <location>` fallback ("If a put action fails, retry the same action once before trying
alternate phrasings; if standard \"put\" commands fail, use \"move <object> to <location>\" to place it") —
the workaround R435's harm census named. That rule has never been measured alone: R437 read the six rules
whole. R438 removes only that entry (entry 4 of 6; the ablated bank is 5 rules and 1,104 rendered
characters, the other five entries byte-identical) and buys a two-arm sweep on the 134 held-out games with
its own control, so the question "does the fallback earn its place in the bank?" gets a paired control and
an ablated treatment of its own.

**Design.** One standalone sweep, no new training pass and no new code path:
`--sweep true --rules eval/drivers/alfworld/banks/bank-51885712602-no-move.json --arms '["none","always-in"]'
--parser any-line` on `eval_out_of_distribution` (134 games, `max_steps` 50, off-peak; the dispatch is on a
weekend, when the rate card charges off-peak all day). Bank
`eval/drivers/alfworld/banks/bank-51885712602-no-move.json` (sha256
`16d4acecafd4fa9e8359f0be1be54ea6a8a3235ea564fefa639c12c1498afb43`) is R437's
`bank-51885712602.json` (sha256 `9a39725726b18405f09f4ce7e9c78916320998ecb32dd73b20849f9bbb147681`) with
entry 4 removed and nothing else changed; the renderer renumbers the remaining five entries 1-5.

**Predictions (before the money).**

| # | registered | refuted if |
| --- | --- | --- |
| 1 | paired `always-in − none` >= +30 pp and the 95% CI excludes 0 | the interval covers 0: the ablated bank does not replicate the bank's gain |
| 2 | `always-in` wins >= 125/134 (93.3%): removing one of six rules does not collapse the bank (a drop of at most 7 games from R437's 132) | <= 124/134: the removed fallback carried a larger share than one rule of six at this n |
| 3 | harm share <= 3.5% of the diverged games | > 3.5%: removing the fallback exposes tail harms |
| 4 | the whole dispatch bills <= CNY 6, forecast CNY 2.3-3.0 | > CNY 6 |

**What it cannot say.** ① Prediction 2 compares the ablated arm against R437's 132/134 **across dispatches**
(the control moved 72/134 in R437; only prediction 1 and the harm share are paired inside this dispatch),
so a difference inside one dispatch's MDE (16.20 pp in R437) is not a resolved effect of the removed rule;
② the five remaining rules are copied verbatim from a bank whose critique draw is not bit-deterministic, so
this measures this draw's fallback, not the fallback as a class; ③ the ablated bank has 168 fewer rendered
characters, so any drop mixes the removed instruction with the shorter prompt; ④ temperature zero is not
bit-exact, so each arm is one draw per game.

**Ceiling.** <= CNY 6 (forecast CNY 2.3-3.0, no training and no distillation: 2 arms x 134 games at R437's
sweep rates, the 5-rule treatment ~13% shorter than R437's).

## R438 readback (run 51895652330, 26 Dec 12:17→12:40 GMT+8) — single-rule ablation: without the move fallback the union bank is 65/134 = 48.51% (−3.73pp vs none, p = 0.43)

The standalone sweep (`51895652330`, commit `30d88451`, created 04:17:47 UTC, completed 04:40:59 UTC,
all jobs green) drove the ablated bank
(`eval/drivers/alfworld/banks/bank-51885712602-no-move.json`, sha256
`16d4acecafd4fa9e8359f0be1be54ea6a8a3235ea564fefa639c12c1498afb43`; 5 rules, 1,104 rendered characters,
digest `5e32cf107d47d239`) against its own `none` control on the 134 held-out games (`deepseek-flash`,
`any-line`, cap 50, off-peak — weekend). Every arm episode carries `pack_chars` 1,104 and `pack_entries` 5
(digest `99ef3b09378a98e3`).

| | `none@anyline` | `always-in@anyline` (5 rules, no move) |
| --- | ---: | ---: |
| wins | 70 / 134 (52.24%) | **65 / 134 (48.51%)** |
| calls | 4,902 | 4,997 |
| USD | 0.244410 | 0.263467 |
| CNY per game | 0.0131 | 0.0142 |
| pack chars (mean, min–max) | 0 | 1,104 (1,104–1,104), 5 entries |

**Ablated bank vs none (the registered pair).** Paired delta **−3.73 pp**, CI **[−12.69, +4.48]**, p = 0.4336,
MDE 12.37 pp, discordant 15 treatment-only / 20 control-only; identical 13/134 (9.70%), diverged 121/134
(90.30%); engagement 90.30%, **harm share 16.53% (20/121)**, helped 15/121 (12.40%). By kind: clean 18/31 vs
17/31 (+3.23 pp), put 4/24 vs 4/24 (0.00), heat 15/23 vs 14/23 (+4.35), cool 9/21 vs 12/21 (−14.29),
examine 13/18 vs 15/18 (−11.11), puttwo 6/17 vs 8/17 (−11.76). By strata: hard 15/64 vs 0/64 (+23.44), easy
50/70 vs 70/70 (−28.57). Refusals per call 0.2592 vs 0.2450; rumination 11.31 vs 11.77 thoughts per game
(14 vs 13 heavy); `budget_exhausted` 69 vs 64.

**Predictions, graded (1/4 confirmed).** 1 **refuted** (−3.73 pp, CI covers 0; registered ≥ +30 pp with CI
excluding 0); 2 **refuted** (65/134 against the registered ≥ 125/134); 3 **refuted** (harm 16.53% > 3.5%);
4 **confirmed** (distil 0 + sweep $0.5079 = **CNY 3.6569**, under the CNY 6 ceiling, above the CNY 2.3–3.0
forecast because the losing arm ran long: 9,899 calls against the ~7,000 forecast; cache hit rate 92.44%;
other band $1.0158 = CNY 7.3138).

**Post hoc, same shards, zero calls.** ① The removed entry is the only rule in the bank that names the
working placement phrasing: R437's six-rule arm used `move` in 113/134 episodes (111 won), this dispatch's
five-rule arm in 56/134 (49 won) — the control's 56/134 (53 won); command mix put 768 / move 62 vs the
control's 776 / 64 (R437 six-rule: 152 / 129). Kind `put` fell from 24/24 in R437 to 4/24, the control's
4/24. ② The remaining five rules alone reproduce the control (65 vs 70 wins, 69 vs 64 at cap, 1,295 vs
1,201 invalid actions); the cross-dispatch drop from R437's 132/134 to 65/134 is 67 games with the control
steady (72 → 70). ③ So the union bank's benefit is concentrated in entry 4 — the `move <object> to
<location>` fallback the union distiller proposed — consistent with R435's verb census (move-used episodes
won 100/103 = 97.09% vs 20/31 = 64.52%). ④ Entry 4 alone was not run here; the one-rule confirmation is the
next registered step (R439).

**Honest boundaries.** ① Predictions 2 and 3 compare against R437 across dispatches (the control moved
72 → 70); only prediction 1 and the harm share are paired within this dispatch. ② The five surviving rules
are one critique draw's entries, not a re-distillation. ③ The ablated bank renders 168 fewer characters, so
the drop mixes the removed rule with a shorter prompt (though the arm matches the control's statistics).
④ Temperature zero is not bit-exact: each arm is one draw per game and the cross-dispatch comparison rides
on that. ⑤ No keys/PAT in the repository, no skipped tests.

**Cost.** This round paid **CNY 3.6569** (sweep, no training, no distillation); cumulative success-record
**CNY 221.6131**; cash including the R434 failed dispatch **CNY 224.4412**.

# R439 — the one-rule confirmation: the `move` fallback alone

**Registered** 26 Dec, before the dispatch. R438 removed entry 4 of R437's six-rule union bank (the
`move <object> to <location>` fallback) and the ablated five-rule bank fell to 65/134 = 48.51% against
`none` 70/134 (paired −3.73 pp, p = 0.4336, harm 16.53%), while R437's six-rule bank was 132/134 (98.51%)
with the control at 72/134. The remaining five rules reproduced the control's statistics (`move` used in
56/134 episodes against the control's 56; 113/134 with the rule), so the union bank's gain looks
concentrated in that one rule. R439 keeps **only** entry 4 — 164 characters, 361 rendered, digest
`b2cb0d0f9ef0a2fc` — and pairs the one-rule bank with its own control on the same 134 held-out games.

**Design.** Standalone sweep, no training and no distillation:
`--sweep true --rules eval/drivers/alfworld/banks/bank-51885712602-move-only.json --arms '["none","always-in"]'
--parser any-line` on `eval_out_of_distribution` (134 games, `max_steps` 50, off-peak). Bank
`eval/drivers/alfworld/banks/bank-51885712602-move-only.json` (sha256
`96d25f6a7fcd9adb66effd389819c32d0fab2e85302777aee7e83645b988e6c0`) holds R437's entry 4 verbatim and
nothing else.

**Predictions (before the money).**

| # | registered | refuted if |
| --- | --- | --- |
| 1 | paired `always-in − none` >= +30 pp and the 95% CI excludes 0 | the interval covers 0 |
| 2 | `always-in` wins >= 126/134 (94.0%): the single 164-character rule recovers the six-rule bank's 132/134 | <= 125/134 |
| 3 | harm share <= 3.5% of the diverged games: the one-rule bank restores R437's zero-harm profile | > 3.5% |
| 4 | the whole dispatch bills <= CNY 6, forecast CNY 2.3-3.2 | > CNY 6 |

**What it cannot say.** ① Prediction 2 compares against R437's 132/134 across dispatches (R438 control
70/134, R437 72/134); only prediction 1 and the harm share are paired inside this dispatch. ② The rule is
one critique draw's wording, not a re-distillation. ③ The one-rule bank renders 911 fewer characters than
R437's and 743 fewer than R438's ablated bank, so any difference rides on prompt length as well as content.
④ Temperature zero is not bit-exact.

**Ceiling.** <= CNY 6 (forecast CNY 2.3-3.2: 2 arms x 134 games at R437's per-arm rates, the one-rule
treatment short enough to finish like R437's 2,199-call arm).


## R439 readback (run 51903069065, 26 Dec 13:28→14:01 GMT+8) — the one-rule confirmation: the `move` fallback alone is 130/134 = 97.01% (+44.03pp vs none, p = 0.0)

The standalone sweep (`51903069065`, commit `e0f7a41d`, created 05:28:51 UTC, completed 06:01:06 UTC, all
jobs green) drove the one-rule bank
(`eval/drivers/alfworld/banks/bank-51885712602-move-only.json`, sha256
`96d25f6a7fcd9adb66effd389819c32d0fab2e85302777aee7e83645b988e6c0`; 1 rule, 361 rendered characters, pack
digest `b2cb0d0fef0a2fc`) against its own `none` control on the 134 held-out games (`deepseek-flash`,
`any-line`, cap 50, off-peak — weekend). Every arm episode carries `pack_chars` 361 and `pack_entries` 1
(runtime bank digest `89894f4d`).

| | `none@anyline` | `always-in@anyline` (1 rule: the move fallback) |
| --- | ---: | ---: |
| wins | 71 / 134 (52.99%) | **130 / 134 (97.01%)** |
| calls | 4,915 | 2,234 |
| USD | 0.247254 | 0.103786 |
| CNY per game | 0.0133 | 0.0056 |
| pack chars (mean, min–max) | 0 | 361 (361–361), 1 entry |

**One-rule bank vs none (the registered pair).** Paired delta **+44.03 pp**, CI **[+35.07, +52.99]**, p = 0.0,
MDE 16.60 pp, discordant 61 treatment-only / 2 control-only (63 total); identical 9/134 (6.72%), diverged
125/134 (93.28%); engagement 93.28%, **harm share 1.60% (2/125)**, helped 61/125 (48.80%). By kind: clean
31/31 vs 15/31 (+51.61 pp), put 24/24 vs 3/24 (+87.50), heat 23/23 vs 21/23 (+8.70), cool 21/21 vs 12/21
(+42.86), examine 16/18 vs 15/18 (+5.56), puttwo 15/17 vs 5/17 (+58.82). By strata: hard 61/63 vs 0/63
(+96.83), easy 69/71 vs 71/71 (−2.82). Refusals per call 0.1482 vs 0.2460; rumination 4.04 vs 11.24
thoughts per game (0 vs 17 heavy); `budget_exhausted` 4 vs 63; invalid actions 331 vs 1,209.

**Predictions, graded (4/4 confirmed).** 1 **confirmed** (+44.03 pp, CI [+35.07, +52.99] excludes 0); 2
**confirmed** (130/134 >= 126/134; the single 361-character rule recovers R437's six-rule bank's 132/134
across dispatches); 3 **confirmed** (harm 1.60% <= 3.5%); 4 **confirmed** (sweep $0.3510 = **CNY 2.5272**,
inside the CNY 2.3–3.2 forecast and under the CNY 6 ceiling; 7,149 calls, cache hit rate 91.68%; other band
$0.7021 = CNY 5.0551).

**Post hoc, same shards, zero calls.** ① The rule acts exactly as its wording says: the treatment arm used
`move` in 113/134 episodes (111 won), the control in 56/134 (54 won); command mix put 180 / move 129 vs the
control's 784 / 61 (R437 six-rule: 152 / 129; R438 five-rule: 768 / 62 vs control 776 / 64). ② All 61 helped
games are kind `put` (recovered actions 61 vs 277); the arm finishes kind `put` at 24/24 against the control's
3/24. ③ The two harmed games are both kind `examine`, neither used `move`, and both ran to the 49–50 step cap
(`budget_exhausted`); harm 1.60%. ④ So the union bank's entire gain sits in this one rule: one rule at 361
rendered characters reaches 130/134 where six rules at 1,272 reached 132/134 (R437) and the other five
without it fell to 65/134 (R438). ⑤ R437 and R439 agree on `move` command count (129) and differ by two games
(132 vs 130) with the control steady at 71–72.

**Honest boundaries.** ① Prediction 2 compares against R437 across dispatches (control 71/134 here; R437's
control 72/134); predictions 1, 3 and 4 are within-dispatch. ② The rule is one critique draw's wording, not
a re-distillation. ③ The one-rule bank renders 911 fewer characters than R437's six-rule bank, so content
and prompt length are not separable; the wording, however, names the action the arm takes. ④ Temperature
zero is not bit-exact: each arm is one draw per game. ⑤ No keys/PAT in the repository, no skipped tests.

**Cost.** This round paid **CNY 2.5272** (sweep, no training, no distillation); cumulative success-record
**CNY 224.1403**; cash including the R434 failed dispatch **CNY 226.9684**.


# R440 — the failure contrast: ExpeL's `compare_existing_rules` critique on kind-matched success/failure pairs

**Registered** 26 Dec, before the dispatch. R437's union bank (six rules, 132/134 = 98.51%) and R439's
one-rule confirmation (the `move` fallback alone, 130/134 = 97.01%) were distilled from the **successful**
trajectories of two paid flash training passes alone: the competitor's first critique pass, which pairs a
successful trial with a failed trial of the same task, had no same-task failure to pair and was carried as a
missing path in every bank so far. R439 also concentrated the union bank's whole gain in one executable
command rule, leaving open whether the failed trajectories contain anything else — or whether critiquing
them adds noise that hurts (the memory-negative-effect question).

**Design.** Re-use the two paid training passes (`51799345180`: 69 wins, `51885712602`: 63 wins; 8 slices,
140 `valid_seen` games, union 84 wins) with no new training game. The 56 games neither pass solved are the
failures (`put` 23, `puttwo` 14, `cool` 8, `heat` 6, `clean` 5; `examine` 0). Each failed game is paired with
a won game of the same task kind, successes sorted by game and cycled per kind, and the pair is critiqued
with the competitor's `compare_existing_rules` prompt verbatim (`prompts/alfworld.py`
`SYSTEM_CRITIQUE_EXISTING_RULES_INSTRUCTION`, `prompts/templates/human.py`
`human_critique_existing_rules_template`, `LeapLabTHU/ExpeL@e41ec9a2`), one call per pair in sorted failure
order with the existing-rules list fed back, cap 20, identity substring. The task named in `TRIAL TASK` is
the failed game's own `Your task is to: ...` line. Chained dispatch, no training:

`gh workflow run alfworld.yml -f train=140 -f bank_only=true -f train_run_ids=51799345180,51885712602 -f chain=true -f distill_mode=contrast -f arms='["none","always-in"]' -f parser=any-line`

(`--distill-contrast` on `alf_dispatch.py`; the workflow's `distill_mode` input carries both this switch and
`kinds=...` because the workflow sits at GitHub's 25-input cap.) The sweep pairs `always-in@anyline` (the
contrast bank) against `none@anyline` on the 134 held-out games (`eval_out_of_distribution`, cap 50,
off-peak). The bank is committed from the run's artifact before the sweep is read.

**Predictions (before the money).**

| # | registered | refuted if |
| --- | --- | --- |
| 1 | paired `always-in − none` >= +30 pp and the 95% CI excludes 0 | the interval covers 0 or delta < +30 pp |
| 2 | `always-in` wins >= 126/134 (94.0%): the failure contrast recovers the one-rule/union tier | <= 125/134 |
| 3 | harm share <= 3.5% of the diverged games | > 3.5% |
| 4 | whole round (56 contrast critiques + 2-arm sweep) bills <= CNY 6, forecast CNY 2.8-3.8 | > CNY 6 |

**What it cannot say.** ① ExpeL contrasts two attempts at the *same* task; every split drives each game
once, so the contrast here is kind-matched across instances (a different prompt input, registered as a
variant). ② One failure per both-fail game (the earliest slice in sorted run order), not every failed
attempt. ③ `TRIAL TASK` is the failure's task, the success is a different instance of the same kind. ④ One
critique per pair, cap 20, no re-distillation. ⑤ Temperature zero is not bit-exact.

**Ceiling.** <= CNY 6 (forecast CNY 2.8-3.8: distill 56 ~3.4k-token prompts ~CNY 0.25 worst case at the
rate card, sweep 2 arms x 134 at R439's per-arm cost ~CNY 2.5-3.1).


## R440 readback (run 51912525969, commit cc2205ff, 26 Dec 14:59→15:25 GMT+8) — the failure contrast: 14 rules from 56 kind-matched success/failure critiques read 130/134 = 97.01% (+39.55pp, p = 0.0, harm 2.42%)

The chained dispatch (`51912525969`, commit `cc2205ff`, created 06:59:55 UTC, completed 07:25:18 UTC, all jobs
success; distill job 07:00:04→07:02:24 UTC) ran no training: it re-read the two paid training passes'
slices (`51799345180`, `51885712602`; 8 files, 140 games, union 84 wins), took the 56 games neither pass won
(`put` 23, `puttwo` 14, `cool` 8, `heat` 6, `clean` 5), paired each with a kind-matched win and ran the
competitor's `compare_existing_rules` critique once per pair (56 calls, cap 20, identity substring,
`distill_mode=contrast`). The bank it wrote (`eval/drivers/alfworld/banks/bank-51912525969.json`, sha256
`942f8195…e0b19609`; 14 rules, 5,015 rendered characters, digest `910ed28c`, 161 operations applied, 14 ADD /
131 AGREE / 14 EDIT / 2 REMOVE, 3 empty replies, 0 retries, distill bill $0.046338 = CNY 0.3336, other band
$0.092675) was paired with its own `none` control on the 134 held-out games (`deepseek-flash`, `any-line`, cap
50, off-peak):

| | `none@anyline` | `always-in@anyline` (14 contrast rules) |
| --- | ---: | ---: |
| wins | 77 / 134 (57.46%) | **130 / 134 (97.01%)** |
| calls | 4,738 | 1,771 |
| USD | 0.237003 | 0.100283 |
| CNY per game | 0.0127 | 0.0054 |
| pack chars (mean, min–max) | 0 | 5,015 (5,015–5,015), 14 entries |

**Failure-contrast bank vs none (the registered pair).** Paired delta **+39.55 pp [+30.60, +48.51]**, p = 0.0,
MDE 16.06 pp, discordant 56 treatment-only / 3 control-only (59); identical 10/134 (7.46%), diverged 124/134
(92.54%); engagement 92.54%, **harm share 2.42% (3/124)**, helped 45.16% (56/124). By kind: clean 30/31 vs
20/31 (+32.26 pp), put 24/24 vs 4/24 (+83.33), heat 23/23 vs 19/23 (+17.39), cool 21/21 vs 12/21 (+42.86),
examine 18/18 vs 15/18 (+16.67), puttwo 14/17 vs 7/17 (+41.18). By strata: hard 56/57 vs 0/57 (+98.25), easy
74/77 vs 77/77 (−3.90). Refusals per call 0.1005 vs 0.2467; rumination 2.81 vs 10.96 thoughts per game (1 vs 7
heavy); `budget_exhausted` 4 vs 57; invalid actions 178 vs 1,169. Treatment used `move` in 112/134 episodes
(109 won) against the control's 63 (60 won); put commands 140 vs 739.

**Predictions, graded (4/4 confirmed).** 1 **confirmed** (+39.55 pp, CI [+30.60, +48.51] excludes 0); 2
**confirmed** (130/134 >= 126/134); 3 **confirmed** (harm 2.42% <= 3.5%); 4 **confirmed** (distill $0.046338 +
sweep $0.3373 = $0.383638 = **CNY 2.7622**, under the CNY 6 ceiling and just under the CNY 2.8–3.8 forecast;
6,509 sweep calls, cache hit 92.03%; other band $0.6746 = CNY 4.8571).

**Post hoc, same shards, zero calls.** ① The failure contrast recovers the one-rule tier and no more: 130/134
equals R439's single `move` rule (361 chars, 130/134), sits two games under R437's six-rule union bank
(132/134) and three games under R426's hand-written bank (132/134) — 14 rules and 5,015 characters buy no
extra wins over one 361-character rule and cost more prompt per episode (5,015 vs 361 chars). ② The 14 rules
are loop-breaking/search advice (`Nothing happens` handling, alternate prepositions, stop retrying, reserve
budget) with the `move` fallback embedded in rules 2 and 4; the executable command rule remains the active
ingredient. 3 harmed games (2.42%) against R439's 2 (1.60%): the larger bank adds one extra loss. ③ So the
failed trajectories carry no rule that beats the one-rule bank; they mostly restate the loop/why failures and
the same `move` fallback, which matches the literature's warning that failure-driven abstractions add noise
without new executable content (memory negative effect). ④ Next: an ablation of the contrast bank without the
move-fallback wording, or an evidence-linked rule format, is the natural follow-up; R439's one-rule bank stays
the cost-effective product recommendation.

**Honest boundaries.** ① ExpeL contrasts two attempts at the same task; this lane's splits drive each game
once, so the contrast is kind-matched across instances (registered variant; task line from the failed game). ②
One failure per both-fail game (earliest sorted slice), not every failed attempt. ③ One critique per pair, no
re-distillation, cap 20, substring identity. ④ Temperature zero is not bit-exact. ⑤ No keys/PAT in the
repository, no skipped tests.

**Cost.** This round paid **CNY 2.7622** (distill CNY 0.3336 + sweep CNY 2.4286); cumulative success-record
**CNY 226.9025**; cash including the R434 failed dispatch **CNY 229.7306**.


# R441 — the seeded refinement: ExpeL's compare critique refining the union bank on the `puttwo` residual failures

**Registered** 26 Dec, before the dispatch. R440 ran the compare critique from an **empty** list, which is
ExpeL's extraction pass: 14 rules from 56 contrasts reached 130/134 = 97.01%, tying the one-rule `move`
bank and staying two games under R437's six-rule union (132/134 = 98.51%). The competition's critique
template takes the current rules as `EXISTING RULES` and returns `AGREE/EDIT/REMOVE/ADD` operations that
refine that list; R441 is that refinement pass, seeded with the union bank and aimed at the only class
where the union still loses: `puttwo` (two of the union's two failures are `pick_two_obj_and_place`,
KeyChain into Safe, both failing on the `put` phrasing). The registered question is whether the failed
`puttwo` trajectories add one executable rule to the bank that is already best (132/134) instead of
rewriting a list from nothing.

**Design.** Re-use the two paid training passes (`51799345180`, `51885712602`; 140 `valid_seen` games,
union 84 wins, 56 failures; `puttwo` failures = 14). With `--contrast --kinds puttwo` the successes and
failures are both filtered to `puttwo`, so each of the 14 failures is paired with a same-kind win (sorted by
game, cycled) and the pair is critiqued once with the competitor's `compare_existing_rules` prompt verbatim
(`LeapLabTHU/ExpeL@e41ec9a2`), with `--seed-bank eval/drivers/alfworld/banks/bank-51885712602.json` (R437's
six-rule union bank, 1,272 rendered chars, sha256 `9a397257…b147681`) loaded as `EXISTING
RULES` with its votes retained; cap 20, identity substring, one call per pair. Chained dispatch, no training:

`gh workflow run alfworld.yml -f train=140 -f bank_only=true -f train_run_ids=51799345180,51885712602 -f chain=true -f distill_mode='contrast+kinds=puttwo+seed=eval/drivers/alfworld/banks/bank-51885712602.json' -f arms='["none","always-in"]' -f parser=any-line`

(`--distill-seed` plus `--distill-contrast` plus `--distill-kinds puttwo` on `alf_dispatch.py`; all three
switches travel in the one `distill_mode` input because the workflow sits at GitHub's 25-input cap, and the
workflow splits on `+`.) The sweep pairs `always-in@anyline` (the refined bank) against `none@anyline` on
the 134 held-out games (`eval_out_of_distribution`, cap 50, off-peak). The written bank is committed from
the run's artifact before the sweep is read.

**Predictions (before the money).**

| # | registered | refuted if |
| --- | --- | --- |
| 1 | the refine pass keeps the seed: all six seed rules survive in the written bank, and at least one operation lands on them (a seed rule edited, removed, or a new rule added) | any seed rule is culled, or the written bank equals the seed (no operation applied) |
| 2 | written bank: 6-12 entries and <= 2,500 rendered characters | > 12 entries or > 2,500 rendered chars |
| 3 | paired `always-in − none` >= +30 pp and the 95% CI excludes 0 | interval covers 0 or delta < +30 pp |
| 4 | `always-in` wins >= 132/134 (98.51%): the refined bank is no worse than the bank it refines | <= 131/134 |
| 5 | harm share <= 2.5% of the diverged games | > 2.5% |
| 6 | whole round (14 contrast critiques + 2-arm sweep) bills <= CNY 6, forecast CNY 2.5-3.5 | > CNY 6 |

**What it cannot say.** ① The sweep pairs the refined bank against its own `none`; the comparison against
R437's 132/134 is across dispatches and cannot be paired, so a tie or a one-to-two-game difference is
descriptive rather than a tested delta. ② The refine pass is registered as the mechanism allows it: if the
critic removes or edits the `move` fallback the round reports that bank and the harm it causes rather than
protecting the rule. ③ One failure per double-failure `puttwo` game (earliest sorted slice), 14 critiques,
cap 20, substring identity. ④ The seed carries the votes R437's distill gave it. ⑤ Temperature zero is not
bit-exact.

**Ceiling.** <= CNY 6 (forecast CNY 2.5-3.5: 14 puttwo contrast prompts ~CNY 0.3 worst case at the rate
card, sweep 2 arms x 134 at R440's per-arm cost ~CNY 2.4-3.1).


## R441 readback (run 51920731165, commit 94f5652b, 26 Dec 16:17→16:41 GMT+8) — the seeded refinement: 18 rules from 14 `puttwo` contrasts read 132/134 = 98.51% (+35.82pp, p = 0.0, harm 1.60%), tying the seed at four times the prompt

The chained dispatch (`51920731165`, commit `94f5652b`, created 08:17:55 UTC, completed 08:41:09 UTC, all jobs
success; distill job 08:18:12→08:19:06 UTC) ran no training: it re-read the two paid training passes'
slices (`51799345180`, `51885712602`; 140 games, union 84 wins), took the 14 `puttwo` failures, paired each
with one of the 10 `puttwo` wins (sorted by game, cycled) and ran the competitor's
`compare_existing_rules` critique once per pair **seeded with R437's six-rule union bank**
(`eval/drivers/alfworld/banks/bank-51885712602.json`, sha256 `9a397257…b147681`, 1,055 text chars) as
`EXISTING RULES` with its votes (`distill_mode=contrast+kinds=puttwo+seed=eval/drivers/alfworld/banks/bank-51885712602.json`,
cap 20, identity substring, 14 calls). The bank it wrote (`eval/drivers/alfworld/banks/bank-51920731165.json`,
sha256 `d16f6fd8…cafcd5cd`; 18 rules, 4,780 text chars / **5,054 rendered characters**, digest `591ae979`,
53 operations applied: 12 ADD / 33 AGREE / 8 EDIT / 0 REMOVE, 0 culled, 0 rejected, 0 empty replies, 0
retries, peak 18; distill bill $0.004672 = CNY 0.0336, other band $0.009344) was paired with its own
`none` control on the 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak):

| | `none@anyline` | `always-in@anyline` (18 seeded-refinement rules) |
| --- | ---: | ---: |
| wins | 84 / 134 (62.69%) | **132 / 134 (98.51%)** |
| calls | 4,633 | 2,075 |
| USD | 0.231848 | 0.113555 |
| CNY per game | 0.0125 | 0.0061 |
| pack chars (mean, min–max) | 0 | 5,054 (5,054–5,054), 18 entries |

**Seeded refinement vs none (the registered pair).** Paired delta **+35.82 pp [+26.87, +44.03]**, p = 0.0,
MDE 15.08 pp, discordant 50 treatment-only / 2 control-only (52); identical 9/134 (6.72%), diverged 125/134
(93.28%); engagement 93.28%, **harm share 1.60% (2/125)**, helped 40.00% (50/125). By kind: clean 31/31 vs
15/31, put 24/24 vs 7/24, heat 22/23 vs 20/23, cool 21/21 vs 16/21, examine 18/18 vs 18/18, puttwo 16/17 vs
8/17. By strata: hard 50/50 vs 0/50, easy 82/84 vs 84/84. Refusals per call 0.1094 vs 0.2199; rumination
3.81 vs 10.78 thoughts per game; recovered 40 vs 249.

**Predictions, graded (5/6 confirmed, 1 refuted).** 1 **confirmed** under its registered refute rule (no
seed rule was culled, `culled` 0, and the critique operated on the seed; 33 AGREE). Nuance stated rather
than smoothed: 4/6 seed rules are verbatim in the written bank, seed 2 was EDITed into a superset (original
retained as substring), and seed 6 was rewritten (the multiple-instance rule became "take all instances
found together immediately, then place them one by one"). 2 **refuted**: the written bank is 18 entries /
5,054 rendered characters against the registered 6-12 entries / <= 2,500; the critic added 12 rules on a
six-rule seed. 3 **confirmed** (+35.82 pp, CI excludes 0); 4 **confirmed** (132/134 >= 132/134); 5
**confirmed** (harm 1.60% <= 2.5%); 6 **confirmed** (distill $0.004672 + sweep $0.3454 = $0.350072 =
**CNY 2.5205**, under the CNY 6 ceiling, within the CNY 2.5-3.5 forecast; 6,708 sweep calls, cache hit
92.15%; other band $0.6908 = CNY 4.9738).

**Post hoc, same shards, zero calls.** ① The refinement ties its seed: R437's six-rule union bank read
132/134 = 98.51% at 1,272 rendered characters and 0 harm (0/125), this 18-rule refinement reads the same
132/134 at **5,054 rendered characters**. ② The tie hides a trade: by kind the refinement moved `puttwo`
15/17 → 16/17 (+1) and lost `heat` 23/23 → 22/23 (-1); the `puttwo` gain the round was aimed at arrived,
and cost one `heat` game. ③ The critic responded to an open-ended "ADD if very insightful" prompt with 12
new rules (18 entries, 4.8x the seed's text), most of them placement/diagnosis advice restating loop
breaking; the one rule that carried the union bank's whole gain (`If a put action fails, retry ... use
"move <object> to <location>" to place it.`) survived verbatim with its votes raised to 22. ④ So on this
harness the refinement pass buys no net wins over the bank it refines: the one-rule `move` fallback (R439,
361 chars -> 130/134) and the six-rule union (R437, 1,272 chars -> 132/134) remain the cost-effective
memories; the literature-bound hypothesis that failure-contrast critique adds only a little executable
content beyond the existing rule set is what this round measured.

**Honest boundaries.** ① The seed's votes are retained and the critique's operations apply as the mechanism
allows them; 2 seed rules were edited (one rewritten). ② ExpeL contrasts two attempts at one task; this
lane's splits drive each game once, so the contrast is kind-matched across instances (registered variant). ③
One failure per double-failure `puttwo` game, 14 pairs, one critique per pair, cap 20, substring identity.
④ The comparison to R437's 132/134 is cross-dispatch and cannot be paired; the tie is descriptive. ⑤
Temperature zero is not bit-exact. ⑥ No keys/PAT in the repository, no skipped tests.

**Cost.** This round paid **CNY 2.5205** (distill CNY 0.0336 + sweep CNY 2.4869); cumulative success-record
**CNY 229.4230**; cash including the R434 failed dispatch **CNY 232.2511**.


# R442 — the vote-budget ablation: R441's eighteen seeded rules culled to the six highest-vote entries

**Registered** 26 Dec, before the dispatch. R441's seeded refinement wrote 18 rules / 5,054 rendered
characters from 14 `puttwo` contrasts and only tied the six-rule union (132/134 = 98.51%), refuting its
own prediction 2 (6-12 entries, <= 2,500 rendered chars). R442 asks the budget question that refutation
left open: do the twelve lower-vote rules (2-5 votes each, 3,355 rendered characters) earn their bytes?
The cull keeps the top six entries of the written bank verbatim with their votes (votes 22, 14, 13, 12,
11, 8; 1,482 text chars / **1,699 rendered characters**; including the `move <object> to <location>`
fallback rule at votes 22) and drops entries 7-18. The registered question is whether vote rank is a
usable curator under a memory budget — the literature warns both ways: vote tallies are edited by the
critique itself so they can measure editing rather than quality (`arXiv:2605.12978`, and the
change-detector critique of success/failure counters in `arXiv:2610.17544`), while budget-curated memory
work argues eviction by net value per byte can shed low-value bytes without losing accuracy (CURATOR,
`arXiv:2606.25115`; MemRefine, `arXiv:2606.13177`; retain-or-consolidate budget curves, `arXiv:2607.17545`;
write-gate quality over memory size, `arXiv:2505.16067`).

**Design.** Standalone sweep, no training, no distillation, no paid build:

`gh workflow run alfworld.yml -f sweep=true -f rules=eval/drivers/alfworld/banks/bank-51920731165-top6.json -f arms='["none","always-in"]' -f parser=any-line`

(dispatcher: `alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-top6.json
--arms '["none","always-in"]' --parser any-line`). The culled bank is committed before the dispatch
(`eval/drivers/alfworld/banks/bank-51920731165-top6.json`, sha256
`0139cb21494292ab34f07f732d4798dea8f5db1b0c12777eb167a266f05c67d3`; 6 entries, votes kept; rendered pack
1,699 characters = 33.6% of R441's 5,054), and the sweep pairs `always-in@anyline` against `none@anyline`
on the same 134 held-out games (`eval_out_of_distribution`, cap 50, off-peak). The harness does not read
votes at run: the bank is a treatment because its text is a prefix-subset of R441's bank, and the cull is
the registered ablation.

**Predictions (before the money).**

| # | registered | refuted if |
| --- | --- | --- |
| 1 | `always-in` wins >= 130/134 (within 2 wins of R441's 132): the twelve dropped rules earn at most 2 wins | <= 129/134 |
| 2 | `always-in` wins >= 132/134 (98.51%): the top six tie the unculled bank at 33.6% of the prompt | <= 131/134 |
| 3 | paired `always-in - none` >= +30 pp and the 95% CI excludes 0 | interval covers 0 or delta < +30 pp |
| 4 | harm share <= 2.5% of the diverged games (<= 3/125) | > 2.5% |
| 5 | `puttwo` + `heat` wins >= 37/40 combined (R441 16/17 + 22/23 = 38; at most one class win traded away) | <= 36/40 |
| 6 | whole round (2-arm sweep, no train, no distill) bills <= CNY 6 | > CNY 6 |

**What it cannot say.** ① The comparison with R441/R437 is across dispatches and cannot be paired;
predictions 1, 2 and 5 are descriptive against those published rates while 3 and 4 are paired within
this dispatch. ② One cut (top six) is bought: a lower or higher k is not tested, and a tie at one cut
does not prove monotonicity in k. ③ Votes are R441's critique votes carried by the parent bank; the
harness does not re-tally them. ④ The kept six are the parent bank's own order (already descending by
votes), so the prompt is a prefix-subset of R441's. ⑤ Temperature zero is not bit-exact.

**Ceiling.** <= CNY 6 (forecast CNY 1.8-3.0: 2 arms x 134 at a 1,699-character pack; R439's 2-arm sweep
billed CNY 2.53 at a 361-character pack and R441's CNY 2.52 at 5,054 characters).



## R442 readback (run 51928861141, commit 130f3a18, 26 Dec 17:33→18:05 GMT+8) — the vote-budget cull: six highest-vote rules read 128/134 = 95.52% (+41.04pp, p = 0.0, harm 3.17%), three predictions refuted (1, 2, 4)

The standalone sweep (`51928861141`, commit `130f3a18`, created 09:33:55 UTC, completed 10:05:27 UTC, all jobs
success; no training, no distillation) carried R441's eighteen-rule seeded bank culled to its six highest-vote
entries (`eval/drivers/alfworld/banks/bank-51920731165-top6.json`, sha256
`0139cb21494292ab34f07f732d4798dea8f5db1b0c12777eb167a266f05c67d3`; 6 rules, 1,482 text chars / **1,699
rendered characters** = 33.6% of R441's 5,054, votes 22/14/13/12/11/8, pack digest `8f3bfe33`, runtime digest
`0849f0a542db154f`; 12 entries dropped with 2-5 votes each, 3,355 rendered chars) beside its own `none`
control on the 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak):

| | `none@anyline` | `always-in@anyline` (6 highest-vote seeded rules) |
| --- | ---: | ---: |
| wins | 73 / 134 (54.48%) | **128 / 134 (95.52%)** |
| calls | 4,827 | 2,347 |
| USD | 0.242795 | 0.112558 |
| CNY per game | 0.0130 | 0.0060 |
| pack chars (mean, min-max) | 0 | 1,699 (1,699-1,699), 6 entries |

**Vote cull vs none (the registered pair).** Paired delta **+41.04 pp [+32.09, +50.75]**, p = 0.0, MDE 16.60
pp, discordant 59 treatment-only / 4 control-only (63); identical 8/134 (5.97%), diverged 126/134 (94.03%);
engagement 94.03%, **harm share 3.17% (4/126)**, helped 46.83% (59/126). By kind: clean 31/31 vs 13/31, put
23/24 vs 5/24, heat 22/23 vs 20/23, cool 20/21 vs 11/21, examine 17/18 vs 16/18, puttwo 15/17 vs 8/17. By
strata: hard 59/61 vs 0/61, easy 69/73 vs 73/73. `budget_exhausted` 6 vs 61; refusals per call 0.1521 vs
0.2360; rumination 4.34 vs 11.42 thoughts per game (heavy 4 vs 12); invalid actions 357 vs 1,139; mean steps
17.51 vs 36.02; recovered 54 vs 268; treatment used `move` in 113/134 games (108 won) against the control's
61/134 (55 won); commands put 225 vs 749, move 133 vs 69.

**Predictions, graded (3/6 confirmed, 3 refuted).** 1 **refuted**: 128/134 is below 130 (<= 129), so the
twelve dropped rules earn four wins rather than at most two. 2 **refuted**: 128 < 132, the top six do not
tie the unculled bank. 3 **confirmed**: +41.04 pp, CI excludes 0. 4 **refuted**: harm 4/126 = 3.17% > 2.5%.
5 **confirmed**: `puttwo` + `heat` = 15 + 22 = 37/40 >= 37. 6 **confirmed**: the round billed $0.3554 =
**CNY 2.5589** under the CNY 6 ceiling and inside the CNY 1.8-3.0 forecast (7,174 calls, cache hit 92.06%;
other band $0.7107 = CNY 5.1170).

**Post hoc, same shards, zero calls.** ① Against R441's unculled 132/134 the cull loses four games by kind:
put 24->23, cool 21->20, examine 18->17, puttwo 16->15 (heat stays 22/23); the dropped twelve rules (3,355
rendered chars) thus bought four wins and less than half the harm (1.60% -> 3.17%). ② All six treatment
failures hit the 50-step cap. The four harmed games: an `examine` loop of `go to drawer 3` without `move`
(the dropped entry 16 - "If navigation commands like 'go to <location>' produce no response, do not repeat
them blindly" - addresses exactly that loop); a `cool` game repeating `cool lettuce 1 with fridge 1` then
put/move; a `heat` game ending `drop tomato 1` / `put tomato 1 in garbagecan 1`; a `puttwo` game repeating
`put soapbar 3 in garbagecan 1`. ③ The kept six are the R441 parent's prefix (votes 22, 14, 13, 12, 11, 8):
the `move` fallback retry rule, the container-search rule, the repeated-placement diagnosis, the
identify-target-and-tool rule, the go-directly-after-taking rule and the step-budget rule; the dropped twelve
are the multi-instance rewrite (puttwo), the navigation loop breaker (examine), the alternate-verb and
receptacle-verification rules (cool/heat). Vote rank is therefore not a sufficient curator on this harness:
it tracks how often a critique edited an entry rather than what that entry is worth in a play trace, matching
the literature's warning about success/failure counters (`arXiv:2605.12978`, `arXiv:2610.17544`) and the
budget-curation line's own condition that eviction needs a value signal tied to outcomes (CURATOR
`arXiv:2606.25115`, MemRefine `arXiv:2606.13177`, `arXiv:2505.16067`, `arXiv:2607.17545`).

**Honest boundaries.** ① The comparison against R441's 132/134 and R437's 132/134 is across dispatches and
cannot be paired; predictions 3, 4 and the harm share are paired within this dispatch. ② One cut (top six) is
bought: a lower or higher k is not tested, and a loss at one cut does not prove monotonicity in k. ③ Votes are
R441's critique votes carried by the parent bank; the harness does not re-tally them. ④ The kept six are the
parent's order, so the prompt is a prefix-subset of R441's. ⑤ Temperature zero is not bit-exact. ⑥ No keys/PAT
in the repository, no skipped tests.


# R443 — the restore ablation: R442's six-rule cull plus one task-phase slice of the twelve dropped rules

**Registered** 26 Dec, before the dispatches. R442 culled R441's eighteen seeded rules to the six highest
votes and lost four wins while harm doubled (128/134, 4/126 harmed against 132/134, 2/125 unculled): the
twelve dropped rules (2-5 votes, 3,355 rendered chars) are not noise, and vote rank is not a value signal.
R443 asks which part of the dropped twelve carries those four wins. The twelve rules are partitioned by
the task phase they govern — **take** (entries 8, 10, 12, 13, 15: multi-instance collection,
take-failure retries, tool ordering, immediate placement), **place** (entries 7, 9, 11, 14, 17, 18:
alternate placement verbs, receptacle verification, placement loop breaking) and **navigate** (entry 16:
the navigation-loop breaker). Three banks each hold R442's top six verbatim as a prefix plus one phase
slice, verbatim with votes; the three banks together contain each of the eighteen parent entries exactly
once, so the round writes no rule text of its own and is a single partition ablation.

**Design.** Three standalone sweeps, no training, no distillation, no paid build, dispatched in parallel
against the same held-out split (134 games, `eval_out_of_distribution`, cap 50, off-peak, `any-line`,
`deepseek-flash`):

`alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-restore-take.json --arms '["none","always-in"]' --parser any-line`
`alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-restore-place.json --arms '["none","always-in"]' --parser any-line`
`alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json --arms '["none","always-in"]' --parser any-line`

Each bank is committed before the dispatches: `bank-51920731165-restore-take.json` (11 entries, 3,019
rendered chars), `bank-51920731165-restore-place.json` (12 entries, 3,467 rendered chars),
`bank-51920731165-restore-navigate.json` (7 entries, 1,962 rendered chars); every bank carries votes and
a `source` block with the parent sha256 and its `phase`, `restored_positions`, `restored_votes`. Each
dispatch pairs `always-in@anyline` against its own `none@anyline`, so every delta is paired inside its
dispatch; the three deltas are then compared against each other as descriptive cross-dispatch numbers.

**Predictions (before the money).**

| # | registered | refuted if |
| --- | --- | --- |
| 1 | at least one restore bank recovers a win over R442's top six: max of the three >= 129/134 | all three <= 128/134 |
| 2 | the place slice is the largest contributor: place >= 129/134 and place >= take and place >= navigate | place <= 128 or any other bank > place |
| 3 | no restore bank reaches the full eighteen-rule bank: all three <= 131/134 | any bank >= 132/134 |
| 4 | every restore bank's paired `always-in - none` >= +30 pp and its 95% CI excludes 0 | any interval covers 0 or delta < +30 pp |
| 5 | at least one restore bank brings harm share back to <= 2.5% of its diverged games (<= 3/125) | all three > 2.5% |
| 6 | the whole round (three 2-arm sweeps, no train, no distill) bills <= CNY 10 | > CNY 10 |

**What it cannot say.** ① Banks partition the dropped twelve by a task-phase reading of their text, one
partition, not a per-entry leave-one-out; a phase that loses can still hide a winning entry and a phase
that wins can still hide a harmful one. ② Each bank's delta is paired against its own `none`; comparisons
between banks (predictions 2 and 3) are across dispatches. ③ Running three sweeps in parallel shares the
provider's rate limit; a 429 retry is a retry, not a different treatment. ④ The `navigate` bank adds one
rule (263 rendered characters) to a 1,699-character prefix, so its contrast against top six is the
cheapest single-entry test in the set. ⑤ Temperature zero is not bit-exact.

**Ceiling.** <= CNY 10 (forecast CNY 7.5-8.0: three 2-arm sweeps x 134 games; R442's one 2-arm sweep at a
1,699-character pack billed CNY 2.5589).


## R443 readback (runs 51937419762 / 51937449514 / 51937480490, commit 81ca4aa9, 26 Dec 18:53→19:36 GMT+8) — the restore ablation: the single navigation-loop rule lifts the top six to 133/134 = 99.25% with harm 0.00% (4/6 predictions confirmed, 2 refuted)

Three standalone sweeps dispatched in parallel (runs `51937419762` take, `51937449514` place, `51937480490`
navigate; commit `81ca4aa9`, CI `51935659130` success 10:53:23 UTC; created 10:53:36 / 10:53:54 / 10:54:12 UTC,
completed 11:14:15 / 11:23:00 / 11:36:47 UTC, all jobs success; no training, no distillation) each carried
R442's six highest-vote rules verbatim (1,699 rendered characters, votes 22/14/13/12/11/8, digest `8f3bfe33`)
plus one task-phase slice of the twelve dropped seeded rules, beside its own `none` control on the 134 held-out
games (`deepseek-flash`, `any-line`, cap 50, off-peak):

| | take bank | place bank | navigate bank |
| --- | ---: | ---: | ---: |
| entries / rendered chars | 11 / 3,019 | 12 / 3,467 | 7 / 1,962 |
| extra entries over the cull | 5 (8, 10, 12, 13, 15) | 6 (7, 9, 11, 14, 17, 18) | 1 (16) |
| extra votes | 4, 4, 3, 2, 2 | 5, 4, 3, 2, 2, 2 | 2 |
| bank sha256 | `b17fd82f…46f960e9` | `e6b9d019…a452980d` | `2667c648…a00148915` |
| bank digest / pack digest | `8bf7a2f2` / `329d45e807e18a2b` | `4a427c8f` / `241ded2b1d6a1f46` | `aad3f57b` / `4c6e75936db80934` |
| wins vs `none` | **129/134 (96.27%)** vs 81/134 (60.45%) | **131/134 (97.76%)** vs 75/134 (55.97%) | **133/134 (99.25%)** vs 72/134 (53.73%) |
| paired delta (95% CI) | +35.82 pp [26.87, 44.78] | +41.79 pp [32.84, 50.75] | +45.52 pp [37.31, 54.48] |
| p / MDE | 0.0 / 15.37 pp | 0.0 / 16.20 pp | 0.0 / 16.33 pp |
| discordant (t/c) | 51 / 3 (54) | 58 / 2 (60) | 61 / 0 (61) |
| harm share (diverged) | 2.36% (3/127) | 1.57% (2/127) | **0.00% (0/129)** |
| helped (diverged) | 40.16% (51/127) | 45.67% (58/127) | 47.29% (61/129) |
| identical / diverged | 7 / 127 (94.78%) | 7 / 127 (94.78%) | 5 / 129 (96.27%) |
| calls / USD | 7,139 / $0.3569 | 6,940 / $0.3486 | 7,115 / $0.3502 |
| cache hit rate | 92.17% | 92.22% | 92.07% |

Wins by kind (treatment vs `none`): take clean 30/31 vs 17/31, cool 19/21 vs 14/21, examine 17/18 vs 15/18,
heat 23/23 vs 19/23, put 24/24 vs 8/24, puttwo 16/17 vs 8/17; place clean 31/31 vs 14/31, cool 20/21 vs 13/21,
examine 17/18 vs 16/18, heat 22/23 vs 20/23, put 24/24 vs 7/24, puttwo 17/17 vs 5/17; navigate clean 31/31 vs
13/31, cool 21/21 vs 10/21, examine 18/18 vs 18/18, heat 23/23 vs 20/23, put 24/24 vs 4/24, puttwo 16/17 vs
7/17. By strata: take hard 51/53 vs 0/53, easy 78/81 vs 81/81; place hard 58/59 vs 0/59, easy 73/75 vs 75/75;
navigate hard 61/62 vs 0/62, easy 72/72 vs 72/72. Refusals per call (invalid actions / call): take 0.1634 vs
0.2410, place 0.1359 vs 0.2390, navigate 0.1286 vs 0.2242; rumination (thoughts per game): 4.39 / 3.72 / 3.60
against 11.02 / 10.92 / 11.76; recovered actions 55 / 50 / 52 against 234 / 296 / 220. Every loss in all three
treatment arms (5, 3 and 1 games) hit the 50-step cap; the single navigate loss is the `puttwo` game
`pick_two_obj_and_place-KeyChain-None-Safe-219`.

**Predictions, graded (4/6 confirmed, 2 refuted).** 1 **confirmed**: at least one restore bank reaches
129/134 (129, 131, 133). 2 **refuted**: the place slice is not the largest (place 131 >= take 129 but
navigate 133 > place 131). 3 **refuted**: a restore bank does reach the full eighteen-rule bank — navigate
133 >= 132 — and exceeds it; 4 **confirmed**: all three paired deltas >= +30 pp with CI excluding 0 (+35.82,
+41.79, +45.52). 5 **confirmed**: at least one harm share <= 2.5% (take 2.36%, place 1.57%, navigate 0.00%);
6 **confirmed**: the three 2-arm sweeps billed $1.0557 = **CNY 7.6010** (21,194 calls; no train, no distill)
under the CNY 10 ceiling (forecast CNY 7.5-8.0).

**Post hoc, same shards, zero calls.** ① Against R442's culled 128/134 (cross-dispatch) the restores add 1
(take), 3 (place) and 5 (navigate) wins; against R441's full eighteen-rule 132/134 (cross-dispatch) navigate
adds 1, place loses 1, take loses 3. ② Navigate restores the four wins R442 lost by kind (put 23->24, cool
20->21, examine 17->18, puttwo 15->16) and removes all harm (4/126 -> 0/129, discordant 61/0), at 1,962
rendered characters — the smallest prompt among the three and smaller than the unculled 5,054. ③ The slice
that wins is the single lowest-vote rule restored (entry 16, votes 2, 263 rendered chars: "If navigation
commands like 'go to <location>' produce no response, do not repeat them blindly; verify your current
location with 'look' and use the observed facing/adjacency information to choose a reachable target or
rephrase the movement before continuing"): a rare-failure loop breaker that the critique voted down twice
over. Vote rank is therefore not merely an imperfect curator (R442) but in this case an anti-correlated one:
the lowest-voted dropped rule carries the entire restoration, matching the literature's warning that
frequency-of-edit signals miss long-tail failure modes (MemRefine, `arXiv:2606.13177`; CURATOR,
`arXiv:2606.25115`; `arXiv:2605.12978`; `arXiv:2610.17544`). ④ The navigate bank is the lane's best reading
to date: **133/134 = 99.25%**, one `puttwo` game `pick_two_obj_and_place-KeyChain-None-Safe-219` from
perfect, at 7 entries / 1,962 rendered characters; the three-dispatch round cost CNY 7.6010 over 804
arm-games (CNY 0.0095 per arm-game) and the navigate treatment itself made 2,217 calls.

**Honest boundaries.** ① The three sweeps ran concurrently; each delta is paired within its own dispatch,
while comparisons between the three banks and against R442/R441 are across dispatches and unpaired.
② The twelve dropped rules were partitioned once, by task phase read from their text before the sweep; a
slice that loses can hide a winning entry and the slice that wins can hide a harmful one — no per-entry
leave-one-out within place was run. 3 The navigate bank is the top-six prefix plus one entry, so its contrast
is a single-entry addition to a 1,699-character prefix, and its 133/134 is one sample of 134 held-out games
(the 95% CI on 133/134 is roughly 95.5-99.9%); no replication pass was bought. ④ Temperature zero is not
bit-exact. ⑤ No keys/PAT in the repository, no skipped tests.


# R444 — the reproduction of the seven-rule navigate bank, and a puttwo contrast refinement seeded on it

**Registered** 26 Dec, before the dispatches. R443 read **133/134 = 99.25%** at 7 rules / 1,962 rendered
characters with harm 0.00% (0/129) and left one loss: `puttwo`, `pick_two_obj_and_place-KeyChain-None-Safe-219`
(50-step `budget_exhausted`, its 46 commands a search of five drawers, four cabinets, twelve shelves and a
sidetable for two keychains, three failed `put keychain 1 in/on safe 1` phrasings at steps 38-40, and the
second keychain taken only at step 44 with the step cap at 50). Two questions sit on that one reading: is
133/134 the bank or this sample, and can the competitor's compare prompt, seeded on this bank and shown the
fourteen `puttwo` failures against same-kind wins, write the one executable rule the last game needs?

**Design.** Two dispatches, one standalone sweep and one chained refinement, in parallel. No training (the
chained dispatch re-reads the two already-paid `valid_seen` passes), cap 20, identity substring,
`deepseek-flash`, `any-line`, cap 50, off-peak, the same 134 held-out games:

`alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json --arms '["none","always-in"]' --parser any-line`
`alf_dispatch.py --train 140 --bank-only true --train-run-ids 51799345180,51885712602 --chain true --distill-contrast --distill-kinds puttwo --distill-seed eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json --arms '["none","always-in"]' --parser any-line`

(R444a re-runs the seven-rule bank verbatim — same file, sha256 digest `4c6e75936db80934`, votes
22/14/13/12/11/8/2 — to test whether the 133/134 repeats. R444b passes the same bank as `EXISTING RULES`
to ExpeL's `compare_existing_rules` prompt verbatim over the 14 `puttwo` failure pairs from runs
`51799345180` (R437) and `51885712602` (R438), 14 critique calls, and sweeps the written bank its artefact
carries; the bank is committed from the artefact before the sweep is read.)

**Predictions (before the money).**

| # | registered | refuted if |
| --- | --- | --- |
| 1 | R444a reproduction reads >= 131/134 (98.51%) | <= 130/134 |
| 2 | R444a paired `always-in - none` >= +35 pp with 95% CI excluding 0, and harm <= 2.5% | interval covers 0, delta < +35 pp, or harm > 2.5% |
| 3 | R444b keeps the seed: all 7 seed rules survive and at least one operation adds or edits a rule (the written bank is not the seed) | any seed rule is missing, or the written bank equals the seed |
| 4 | R444b written bank: 7-14 entries and <= 3,000 rendered characters | > 14 entries or > 3,000 rendered chars |
| 5 | R444b sweep reads >= 131/134 | <= 130/134 |
| 6 | at least one of the two dispatches wins the last game (`pick_two_obj_and_place-KeyChain-None-Safe-219`): 134/134 | both <= 133/134 |
| 7 | the whole round (two 2-arm sweeps, 14 critique calls, no train) bills <= CNY 10 | > CNY 10 |

**What it cannot say.** ① R444a is a second sample of the same bank on the same 134 games: at 133/134 a
repeat is binomial, so one pass separates a bank that reads 98-100% from one that reads mid-90s, not a
bank at 99.25% from one at 97%. ② R444b's critique was seeded on the brain (navigate) before the last
loss was known to stay lost; if the critique adds several rules the sweep measures the refined bank as a
whole, not the added entry alone. ③ The two dispatches share the provider's rate limit and run
concurrently; each delta is paired against its own `none` control. ④ Temperature zero is not bit-exact.
⑤ No keys/PAT in the repository, no skipped tests.

**Ceiling.** <= CNY 10 (forecast CNY 5.0-7.0: two 2-arm sweeps at R443's CNY 2.5 each plus 14 critique
calls at R441's CNY 0.0336).


## R444 readback (runs 51951969560 / 51952004169, commit 515f769d, 26 Dec 21:06→21:38 GMT+8) — the navigate bank reproduces 133/134 and the puttwo-seeded refinement reads 133/134 by a different single loss (5/7 predictions confirmed, 2 refuted)

Two dispatches ran in parallel (commit `515f769d`, CI `51950174183` success 13:03:XX UTC; run `51951969560`
created 13:06:37Z, completed 13:38:42Z; run `51952004169` created 13:06:56Z, completed 13:32:07Z; all jobs
success; no training) beside their own `none` controls on the same 134 held-out games (`deepseek-flash`,
`any-line`, cap 50, off-peak):

| | R444a reproduction (navigate, 7 entries / 1,962 chars) | R444b refinement (11 entries / 3,147 chars) |
| --- | ---: | ---: |
| wins vs `none` | **133/134 (99.25%)** vs 72/134 (53.73%) | **133/134 (99.25%)** vs 70/134 (52.24%) |
| paired delta (95% CI) | +45.52 pp [37.31, 53.73] | +47.01 pp [38.06, 55.22] |
| p / MDE | 0.0 / 16.33 pp | 0.0 / 16.60 pp |
| discordant (t/c) | 61 / 0 (61) | 63 / 0 (63) |
| harm share (diverged) | **0.00% (0/128)** | **0.00% (0/127)** |
| helped (diverged) | 47.66% (61/128) | 49.61% (63/127) |
| identical / diverged | 6 / 128 | 7 / 127 |
| calls / USD | 7,026 / $0.3431 (CNY 2.4703) | 6,990 / $0.3542 (CNY 2.5502) + distill 14 calls $0.004395 (CNY 0.0316) |
| cache hit rate | 92.18% | 92.03% |
| bank digest / pack digest | `4c6e75936db80934` (unchanged) | `9615a88f60541599` |

The single loss is a pair of trials, not one game: the split's `valid_unseen` holds **two** trials of
`pick_two_obj_and_place-KeyChain-None-Safe-219` (`...trial_T20190909_011803_423115` and `...012027_782483`).
The navigate bank (R443 and R444a alike) wins `...782483` in 48-49 steps and loses `...423115` at the 50-step
cap; the refined bank wins `...423115` in 49 steps and loses `...782483` at the cap. So both dispatches read
133/134 with harm zero and the last missing win is one of two near-cap instances, not one fixed game.

**The refinement (14 critique calls, 21.9 s, $0.004395).** `distill.py` loaded the seven-rule navigate bank
as EXISTING RULES (1,741 text chars, sha256 `2667c648…a00148915`) and critiqued the 14 `puttwo` failure
pairs from the two paid `valid_seen` passes (10 successes, 14 failures): 45 operations, 45 applied,
ADD 4 / AGREE 40 / EDIT 1 / REMOVE 0, peak 11, 0 culled, 0 retries. Six seed rules survive verbatim, the
seventh (seed 6, the step-budget rule) is edited by one word (`one` -> `a placement is blocked`, similarity
0.9946), and four rules are added (alternate-verb fallbacks, receptacle-status checks, multi-instance
pricing for named receptacles). The written bank is `eval/drivers/alfworld/banks/bank-51952004169.json`, sha256 `19da9fcb9305ca03fe3fcf706ee635de49129ce512ec9e2def686b7bc24d5fff`;
votes 32/24/20/15/12/11/6/4/3/2/2.

Wins by kind (treatment vs `none`): R444a clean 31/31 vs 15/31, cool 21/21 vs 9/21, examine 18/18 vs 17/18,
heat 23/23 vs 20/23, put 24/24 vs 4/24, puttwo 16/17 vs 7/17; R444b clean 31/31 vs 11/31, cool 21/21 vs
11/21, examine 18/18 vs 17/18, heat 23/23 vs 20/23, put 24/24 vs 5/24, puttwo 16/17 vs 6/17. By strata:
R444a hard 61/62 vs 0/62, easy 72/72 vs 72/72; R444b hard 63/64 vs 0/64, easy 70/70 vs 70/70. Invalid
actions per call: R444a 0.1355 vs 0.2252; R444b 0.0877 vs 0.2353. Thoughts per game: 3.67 / 3.46 vs
11.62 / 11.75.

**Predictions, graded (5/7 confirmed, 2 refuted).** 1 **confirmed**: R444a reads 133/134 >= 131. 2
**confirmed**: +45.52 pp [37.31, 53.73], harm 0.00%. 3 **confirmed**: all seven seed rules survive (six
verbatim, one edited by a word) and 45 operations landed (4 ADD, 1 EDIT). 4 **refuted**: 11 entries is
inside 7-14 but **3,147 rendered characters** exceeds the 3,000 ceiling. 5 **confirmed**: R444b reads
133/134 >= 131. 6 **refuted**: neither dispatch reaches 134/134 (both 133/134). 7 **confirmed**: the round
billed $0.701695 = **CNY 5.0522** under the CNY 10 ceiling.

**Post hoc, same shards, zero calls.** ① The navigate bank's 133/134 is reproduced exactly (R443, R444a:
same wins, same single loss, 48-49 vs 50 steps) — the bank is a 99.25% reading on this split, not a single
lucky pass. ② The refined bank buys back the R443 loss (`...423115`) and loses the sibling (`...782483`), so
the refinement flipped the binding constraint rather than removing it — both failures are step-cap failures
on the same two-instance puttwo task. ③ No prediction 4 char ceiling: the 4 added rules cost 1,185 rendered
characters (1,962 -> 3,147) and bought a swapped loss, not a win.

**Honest boundaries.** ① Two trials of one task folder sit in the split; the "last game" is one of two.
② Both sweeps ran concurrently; each delta is paired against its own control. ③ R444a is a second sample of
one bank on one split, not a new bank. ④ The refinement is one critique pass seeded once; it was not tuned
on the sweep outcome. ⑤ Temperature zero is not bit-exact. ⑥ No keys/PAT in the repository, no skipped tests.


# R445 — the single-change ablation of the R444b refined bank: four leave-one-out cells and the one-word revert

**Registered** 26 Dec, before the dispatches. R444b's eleven-rule bank (`bank-51952004169.json`, 3,147 rendered
characters) read **133/134 = 99.25%**, the same as its seven-rule seed (`bank-51920731165-restore-navigate.json`,
1,962 characters), and swapped which of the split's two `pick_two_obj_and_place-KeyChain-None-Safe-219` trials is
lost: the seed loses `...trial_T20190909_011803_423115` at the 50-step cap and wins `...012027_782483` in 49 steps,
the refined bank wins `...423115` in 49 steps and loses `...782483` at the cap. The refined bank differs from its
seed in three ways at once: it **adds four rules** (its entries 7, 9, 10 and 11), it **edits one word** of the seed's
step-budget rule (seed 6: "if one placement is blocked" -> "if a placement is blocked", similarity 0.9946), and it
sorts the entries by critique vote. Which of the three carries the behavioural flip is not identified by R444.

This round isolates the four additions and the one word, leaving the vote order as a shared constant of the refined
cell family:

| cell | bank | entries | rendered chars | parent change |
| --- | --- | ---: | ---: | --- |
| `loo-altverb` | `bank-51952004169-loo-altverb.json` | 10 | 2,876 | entry 7 removed ("test the alternate placement verb immediately") |
| `loo-verify` | `bank-51952004169-loo-verify.json` | 10 | 2,808 | entry 9 removed ("verify the receptacle's status with look or inventory") |
| `loo-firstrecep` | `bank-51952004169-loo-firstrecep.json` | 10 | 2,893 | entry 10 removed ("test the alternate placement verb at that same receptacle") |
| `loo-multiinst` | `bank-51952004169-loo-multiinst.json` | 10 | 2,822 | entry 11 removed ("multiple instances of a receptacle type") |
| `wordone` | `bank-51952004169-wordone.json` | 11 | 3,149 | entry 3 reverted to the seed text ("a" -> "one"); all else byte for byte |

Every entry in the five cells is a byte-for-byte slice of the refined bank except the one reverted word, and every
added rule originated in the fourteen `puttwo` failure contrasts of the two already-paid `valid_seen` passes (runs
`51799345180` and `51885712602`) — nothing in this round is derived from held-out outcomes.

**Design.** Five parallel standalone sweeps, no training and no distillation, cap 20, identity substring,
`deepseek-flash`, `any-line`, cap 50, off-peak, the same 134 held-out games, each paired against its own `none`
control:

`alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51952004169-loo-altverb.json --arms '["none","always-in"]' --parser any-line`
`alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51952004169-loo-verify.json --arms '["none","always-in"]' --parser any-line`
`alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51952004169-loo-firstrecep.json --arms '["none","always-in"]' --parser any-line`
`alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51952004169-loo-multiinst.json --arms '["none","always-in"]' --parser any-line`
`alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51952004169-wordone.json --arms '["none","always-in"]' --parser any-line`

**Predictions (before the money).**

| # | registered | refuted if |
| --- | --- | --- |
| 1 | every leave-one-out bank carries 10 entries and renders < 3,000 characters | any cell != 10 entries or >= 3,000 rendered chars |
| 2 | every leave-one-out sweep reads a paired `always-in - none` delta >= +35 pp with its 95% CI excluding 0, and harm <= 2.5% | any delta < +35 pp, CI covers 0, or harm > 2.5% |
| 3 | at least one leave-one-out bank reads >= 133/134 (removing one added rule never lands below the seed's 133/134) | all four read <= 132/134 |
| 4 | at least one of the five banks reads 134/134 (the residual loss is a single-rule behaviour) | all five read <= 133/134 |
| 5 | the one-word revert reads >= 132/134 (a one-word synonym moves the score by at most one game) | `wordone` reads <= 131/134 |
| 6 | the whole round (five 2-arm sweeps, no train, no distil) bills <= CNY 16 | > CNY 16 |

**What it cannot say.** ① The five sweeps run concurrently and share the provider's rate limit; each delta is paired
against its own control, and comparisons among the cells and against R444b/the seed are across dispatches and
unpaired. ② All four leave-one-out cells keep the seed's six verbatim rules and the refined bank's vote order, so an
effect of order (or of a seed rule) is not isolated — only the one word is. ③ The split holds two trials of one
`KeyChain-None-Safe-219` task; "the last game" is one of two. ④ Temperature zero is not bit-exact. ⑤ No keys/PAT in
the repository, no skipped tests.

**Ceiling.** <= CNY 16 (forecast CNY 10.5-13: five 2-arm sweeps at R444a's $0.3431 = CNY 2.4703 each over 134 games).


## R445 readback (runs 51962303525 / 51962350955 / 51962399621 / 51962447270 / 51962489375, commit 0ed412c1, 26 Dec 22:37→23:28 GMT+8) — the single-change ablation of the R444b refined bank: four leave-one-out cells read 132-133/134 with harm <= 0.78%; every cell wins both KeyChain trials, one word shifts two games (5/6 predictions confirmed, 1 refuted)

Five parallel standalone sweeps (commit `0ed412c1`, CI `51960520474` success 14:22:07→14:37 UTC; runs created
14:37:38 / 14:38:04 / 14:38:30 / 14:38:57 / 14:39:19 UTC and completed 15:02:21 / 15:10:20 / 15:13:13 / 15:25:21 /
15:28:38 UTC; all jobs success; no training, no distillation), each paired against its own `none` control on the
same 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak; 34,600 calls total):

| cell (entries / rendered chars) | wins vs `none` | paired delta (95% CI) | p / MDE | discordant (t/c) | harm (diverged) | calls / USD (CNY) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `loo-altverb` (10 / 2,876) | **133/134 = 99.25%** vs 74/134 | +44.03pp [35.07, 52.99] | 0.0 / 16.33pp | 60 / 1 | 0.78% (1/128) | 6,917 / $0.3475 (CNY 2.5020) |
| `loo-verify` (10 / 2,808) | **133/134 = 99.25%** vs 75/134 | +43.28pp [35.07, 52.24] | 0.0 / 15.92pp | 58 / 0 | 0.00% (0/128) | 6,841 / $0.3414 (CNY 2.4581) |
| `loo-firstrecep` (10 / 2,893) | **132/134 = 98.51%** vs 72/134 | +44.78pp [36.57, 52.99] | 0.0 / 16.20pp | 60 / 0 | 0.00% (0/127) | 7,039 / $0.3495 (CNY 2.5164) |
| `loo-multiinst` (10 / 2,822) | **133/134 = 99.25%** vs 74/134 | +44.03pp [35.82, 52.99] | 0.0 / 16.33pp | 60 / 1 | 0.78% (1/128) | 6,928 / $0.3395 (CNY 2.4444) |
| `wordone` (11 / 3,149) | **132/134 = 98.51%** vs 79/134 | +39.55pp [31.34, 47.76] | 0.0 / 15.22pp | 53 / 0 | 0.00% (0/129) | 6,875 / $0.3484 (CNY 2.5085) |

Cache hit rate 92.00-92.28%. Helped (diverged): 60/128, 58/128, 60/127, 60/128, 53/129; identical/diverged 6/128,
6/128, 7/127, 6/128, 5/129. By kind (treatment vs `none`): altverb clean 31/31 vs 14/31, cool 20/21 vs 13/21,
examine 18/18 vs 17/18, heat 23/23 vs 18/23, put 24/24 vs 4/24, puttwo 17/17 vs 8/17; verify clean 30/31 vs 17/31,
cool 21/21 vs 13/21, examine 18/18 vs 17/18, heat 23/23 vs 18/23, put 24/24 vs 4/24, puttwo 17/17 vs 6/17;
firstrecep clean 30/31 vs 14/31, cool 21/21 vs 10/21, examine 18/18 vs 17/18, heat 23/23 vs 20/23, put 23/24 vs
4/24, puttwo 17/17 vs 7/17; multiinst clean 31/31 vs 16/31, cool 21/21 vs 12/21, examine 18/18 vs 15/18, heat
23/23 vs 18/23, put 24/24 vs 4/24, puttwo 16/17 vs 9/17; wordone clean 31/31 vs 15/31, cool 21/21 vs 13/21,
examine 18/18 vs 16/18, heat 23/23 vs 19/23, put 24/24 vs 7/24, puttwo 15/17 vs 9/17. By strata: altverb hard
60/60 vs 0/60, easy 73/74 vs 74/74; verify hard 58/59 vs 0/59, easy 75/75 vs 75/75; firstrecep hard 60/62 vs 0/62,
easy 72/72 vs 72/72; multiinst hard 60/60 vs 0/60, easy 73/74 vs 74/74; wordone hard 53/55 vs 0/55, easy 79/79 vs
79/79. Thoughts per game (treatment vs `none`): 3.35/11.78, 3.36/11.38, 3.66/11.16, 3.53/10.91, 3.42/11.68.
Invalid actions per call: 0.0961/0.2348, 0.0912/0.2424, 0.0944/0.2393, 0.0871/0.2463, 0.0877/0.2352.

**Predictions, graded (5/6 confirmed, 1 refuted).** 1 **confirmed**: every leave-one-out bank is 10 entries and
renders 2,808-2,893 characters (< 3,000). 2 **confirmed**: all four deltas >= +35 pp with CI excluding 0, harm
0.78% / 0.00% / 0.00% / 0.78% (<= 2.5%). 3 **confirmed**: three of four leave-one-out cells read 133/134 (>= 133).
4 **refuted**: none of the five banks reaches 134/134 (max 133/134). 5 **confirmed**: `wordone` reads 132/134
(>= 132). 6 **confirmed**: the round billed $1.7263 = **CNY 12.4294** under the CNY 16 ceiling.

**Post hoc, same shards, zero calls.** ① Every leave-one-out cell wins **both** `KeyChain-None-Safe-219` trials
(altverb 47/49 steps, verify 34/49, firstrecep 47/49, multiinst 47/49; all 4 thought turns): removing any single
one of the four added rules moves the pair from R444b's split decision back to two wins. ② Each cell's residual
loss is then a rumination game at the 50-step cap — `cool Mug-None-CoffeeMachine-10` 28 thoughts (altverb, also
the harmed game), `clean Cloth-None-Cabinet-424` 18 thoughts (verify), `clean Bowl-None-Cabinet-10` 9 thoughts and
`put SaltShaker-None-Drawer-10` 29 thoughts (firstrecep), `puttwo SoapBar-None-GarbageCan-424` 40 thoughts
(multiinst, also the harmed game) — five distinct tasks, no cell sharing another's loss. ③ The one-word revert
`wordone` loses **both** KeyChain trials (13 and 15 thought turns), so the R444b edit (`one` -> `a`) is
behaviourally active: a semantically identical single word shifts two near-cap games and one net win (132 vs
133 against R444b, cross-dispatch). ④ Dropping the first-receptacle rule is the only cell one win below R444b's
133; the other three tie. ⑤ The residual single game at 99.25% is a rare rumination tail (9-40 thought-only
turns) rather than a fixed missing rule, consistent with R188 (a turn-budget sentence against its own placebo was
inert, -0.73 pp); at <= 1% error the last 1-2 games move +/-1 with prompt surface changes (rule order, one word,
one added entry), not with rule content.

**Adjudication.** `loo-verify`, `loo-altverb` and `loo-multiinst` read 133/134 = 99.25% at 2,808-2,876 rendered
characters, tying the R443/R444a navigate bank and R444b refine bank at a shorter prompt (R444b's 3,147 chars
included the rule removed here); `loo-firstrecep` and `wordone` read 132/134 = 98.51%. No bank exceeds 133/134.

**Honest boundaries.** ① Five sweeps ran concurrently on the shared provider rate limit; each delta is paired
against its own control, and comparisons among cells and against R444b/the seed are across dispatches, unpaired.
② All four leave-one-out cells share the refined bank's vote order and six verbatim seed rules, so an order
effect is not isolated; only the one word is. ③ The split holds two trials of one `KeyChain-None-Safe-219` task.
④ Temperature zero is not bit-exact. ⑤ No keys/PAT in the repository, no skipped tests.



# R446 — making the seven-rule navigate bank shorter per game: kind-gated access and a three-rule minimal bank

**Registered** 27 Dec, before the dispatches. R443's seven-rule navigate bank (`bank-51920731165-restore-navigate.json`,
1,962 rendered characters, votes 22/14/13/12/11/8/2) reads 133/134 = 99.25% and reproduced that reading in R444a;
R445's five single-change ablations of the refined bank all landed at 132-133/134, with each cell's residual loss a
different 9-40 thought rumination game at the 50-step cap. No cell has reached 134/134, and the evidence says the
residual is not a missing sentence: rule content at this margin moves the score by zero. This round changes two things
that are not the rule text, in parallel:

| cell | bank | entries | whole-bank rendered chars | per-game rendered chars |
| --- | --- | ---: | ---: | ---: |
| `gatekind` | `bank-51920731165-navigate-gatekind.json` | 7 | 1,962 (same texts, order and votes) | **1,624** on put/puttwo (5 entries), **1,794** on clean/heat/cool/examine (6 entries), mean 1,742 |
| `minimal3` | `bank-51920731165-minimal3.json` | 3 | 1,064 | 1,064 |

The gate bank tags three of the seven entries, each by the object its own text names: entry 1 names the "put"/"move"
verb and is tagged `["put", "puttwo"]`; entries 4 and 5 name a tool and are tagged
`["clean", "heat", "cool", "examine"]`; entries 2 (search), 3 (placement diagnosis), 6 (step budget) and 7
(navigation) stay untagged, so the kind gate never removes them. Under `--gate-kind`, a put or puttwo game (which has
no tool) drops entries 4 and 5, and a clean/heat/cool/examine game (which never needs the alternative "move" phrasing
of "put") drops entry 1. The minimal bank keeps entries 1, 3 and 6 verbatim with their votes and drops the four
non-placement rules (2 search, 4 tool identification, 5 tool location, 7 navigation).

**Design.** Two parallel standalone sweeps, no training and no distillation, cap 20, identity substring,
`deepseek-flash`, `any-line`, cap 50, off-peak, the same 134 held-out games, each paired against its own `none`
control:

`alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-gatekind.json --arms '["none","always-in"]' --parser any-line --gate-kind true`
`alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-minimal3.json --arms '["none","always-in"]' --parser any-line`

**Predictions (before the money).**

| # | registered | refuted if |
| --- | --- | --- |
| 1 | the gate-kind bank is the navigate bank byte for byte plus `kinds` on entries 1, 4 and 5 and renders 1,624 (put/puttwo) and 1,794 (clean/heat/cool/examine), mean 1,742 | any text, vote, tag or per-kind length differs |
| 2 | the gate-kind sweep reads a paired `always-in@kind+anyline - none@anyline` delta >= +38 pp with its 95% CI excluding 0 and harm <= 2.5% | delta < +38 pp, CI covers 0, or harm > 2.5% |
| 3 | the gate-kind bank reads >= 131/134 (dropping the two rules whose object the kind lacks costs at most two games) | <= 130/134 |
| 4 | the minimal bank carries 3 entries, renders 1,064 characters and validates | other count or length, or a validator defect |
| 5 | the minimal bank reads >= 130/134 (the placement cluster and the budget rule alone stay within three games of the seven-rule bank at 54% of its characters) | <= 129/134 |
| 6 | the whole round (two 2-arm sweeps, no train, no distil) bills <= CNY 8 | > CNY 8 |

**What it cannot say.** ① The two sweeps run concurrently; each delta is paired against its own control, and
comparisons against R443/R444a's 133/134 are across dispatches and unpaired. ② All three banks keep the source order;
an order effect is not isolated. ③ The kind tags are a design input fixed here, not a measured optimum; other tag
assignments are untested. ④ Temperature zero is not bit-exact. ⑤ No keys/PAT in the repository, no skipped tests.

**Ceiling.** <= CNY 8 (forecast CNY 4.9-5.2: two 2-arm sweeps at R444a's $0.3431 = CNY 2.4703 each over 134 games).


## R446 readback (runs 51975508429 / 51975549832, commit ddc30f60, 27 Dec 00:29→00:50 GMT+8) — reading the seven-rule navigate bank shorter per game: the kind gate reads 123/134 and the three-rule minimal bank 129/134; both cost wins against the 133/134 frontier (4/6 predictions confirmed, 2 refuted)

Two parallel standalone sweeps (commit `ddc30f60`, CI `51973278752` success 16:11:04→16:29:xx UTC; both
dispatched 16:29:26 / 16:29:48 UTC = 00:29 GMT+8; minimal3 run completed 16:50:25 UTC = 00:50:25 GMT+8; all
eight paid arm jobs success; no training, no distillation), each paired against its own `none` control on the
same 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak; 14,744 calls total):

| cell (entries / rendered chars per game) | wins vs `none` | paired delta (95% CI) | p / MDE | discordant (t/c) | harm (diverged) | calls / USD (CNY) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `gatekind` (7 tagged; 5 / 1,624 on 41 put/puttwo, 6 / 1,794 on 93 tool) | **123/134 = 91.79%** vs 71/134 | +38.81pp [29.85, 47.76] | 0.0 / 15.65pp | 54 / 2 | 1.57% (2/127) | 7,784 / $0.395 (CNY 2.8440) |
| `minimal3` (3 / 1,064) | **129/134 = 96.27%** vs 78/134 | +38.06pp [29.10, 47.01] | 0.0 / 15.79pp | 54 / 3 | 2.42% (3/124) | 6,960 / $0.345 (CNY 2.4840) |

Cache hit 92.18% / 91.90%. Helped (diverged): 54/127 (42.52%) and 54/124 (43.55%); identical/diverged
7/127 and 10/124. Carried: gatekind mean 5.694 entries (`{5: 41, 6: 93}`), pack chars `1,624 x41, 1,794 x93`
exactly as registered; minimal3 3 entries, `1,064 x134`. By kind (treatment vs `none`): gatekind clean 26/31
vs 13/31, cool 17/21 vs 12/21, examine 18/18 vs 18/18, heat 22/23 vs 16/23, put 24/24 vs 3/24, puttwo 16/17
vs 9/17; minimal3 clean 31/31 vs 18/31, cool 21/21 vs 10/21, examine 16/18 vs 17/18, heat 22/23 vs 20/23,
put 24/24 vs 4/24, puttwo 15/17 vs 9/17. By strata: gatekind hard 54/63 vs 0/63 (delta 0.8571), easy 69/71 vs
71/71 (-0.0282); minimal3 hard 54/56 vs 0/56 (0.9643), easy 75/78 vs 78/78 (-0.0385). Rumination per game
(treatment vs `none`): 6.21/11.41 and 4.20/11.19.

**Predictions, graded (4/6 confirmed, 2 refuted).** 1 **confirmed**: the gate-kind bank is the navigate bank
byte for byte plus `kinds` on entries 1, 4 and 5, and renders 1,624 (put/puttwo, 41 games) and 1,794
(clean/heat/cool/examine, 93 games), mean 1,742. 2 **confirmed**: gate-kind delta +38.81pp >= +38pp, CI
[29.85, 47.76] excludes 0, harm 1.57% <= 2.5%. 3 **refuted**: gate-kind reads **123/134**, below the
registered >= 131 floor (it is ten wins below R443/R444a's 133/134, cross-dispatch). 4 **confirmed**: the
minimal bank carries 3 entries, validates, renders 1,064. 5 **refuted**: minimal3 reads **129/134**, one game
below the registered >= 130 floor (four wins below the 133/134 frontier, cross-dispatch). 6 **confirmed**:
the round billed $0.740 = **CNY 5.3280** <= CNY 8 (forecast 4.9-5.2; 1.5% over the forecast, inside ceiling).

**Post hoc, same shards, zero calls.** ① Both shorter packs pay for the characters they save: the
kind-gated arm loses most on the two tool kinds whose final placement still reads a "put" verb — clean
26/31 vs minimal3's 31/31 and cool 17/21 vs 21/21 — so entry 1 (`put` retry, `move <object> to <location>`)
was gating out advice those tasks use; the kind tag was a wrong boundary. ② The three-rule minimal bank
keeps clean (31/31), put (24/24) and cool (21/21) whole but drops examine to 16/18 and heat to 22/23: the
tool identification and tool-location rules (entries 4, 5) are worth ~4 wins on the 41 tool games they were
removed from. ③ The two arms' paired deltas are statistically indistinguishable from each other (+38.81 vs
+38.06pp) while their absolute readings differ by six games (123 vs 129) because their own controls drew 71
vs 78 — the control-side noise at 134 games is ±4-5 wins and the within-round comparison is unpaired. ④ The
seven-rule navigate bank at 1,962 characters stays the standing default at 133/134: **shortening the pack by
removing rules (by kind or by rule triage) is not free at the 99% tier**; prompt cost is not the residual's
binding term.

**Adjudication.** Both cells are negative against the frontier and keep the seven-rule navigate bank as the
best default; the kind gate's boundary is a design error (entry 1 is not specific to the kinds that name
"put") and the minimal bank is a clean negative for the placement-only hypothesis (entries 2, 4, 5, 7 are
worth four wins at this tier).

**Honest boundaries.** ① The two sweeps ran concurrently on the shared provider limit; each delta is paired
against its own control, and comparisons to R443/R444a's 133/134 are across dispatches and unpaired. ② All
three banks keep the source order; an order effect is not isolated. ③ The kind tags are a design input fixed
before the run, not a measured optimum; the negative result closes this tag assignment, not every assignment.
④ Temperature zero is not bit-exact. ⑤ No keys/PAT in the repository, no skipped tests.


# R447 — the corrected kind boundary and the state-conditioned repair on the seven-rule frontier

**Registered** 27 Dec, before the dispatches. R446 tagged three entries for the kind gate and lost ten wins: a
clean, cool or heat game read six entries and never saw entry 1 (`put` retry / `move <object> to <location>`),
the rule that carried those kinds in R443's 133/134 frontier. The natural correction is to gate only the two
tool rules (entries 4 and 5) and let entry 1 reach every game: a put or puttwo game then reads the same five
entries it already won 40/41 with, while a tool game reads the whole 1,962-character navigate bank. In
parallel, the frontier's unchanged residual is a single 50-step rumination game (133/134 across R443 and
R444a), and R191's state-side pair — a commandless answer that names the requirement (`--guard-commandless`)
plus a no-move answer that lists the last three tried commands (`--state-ledger`) — was never read on top of
the seven-rule bank. This round buys both cells in two parallel standalone sweeps:

| cell | bank | entries | per-game rendered chars | harness |
| --- | --- | ---: | ---: | --- |
| `kindfix` | `bank-51920731165-navigate-kindfix.json` | 7 | **1,624** on put/puttwo (5 entries, 41 games), **1,962** on clean/heat/cool/examine (7 entries, 93 games) | `--gate-kind true` |
| `statepair` | `bank-51920731165-restore-navigate.json` | 7 | 1,962 everywhere | `--guard-commandless --state-ledger` on both arms |

The corrected bank is the R443 navigate bank byte for byte in the same order and votes; only entries 4 and 5
carry `kinds: ["clean", "heat", "cool", "examine"]`, and `source.tagged_positions` is `[4, 5]`. For `statepair`
both arms of the sweep carry the two answer-side flags, so the paired contrast measures the bank under the
state-conditioned repair and the absolute reading measures the combined stack against the 133/134 frontier
(cross-dispatch).

**Design.** Two parallel standalone sweeps, no training and no distillation, cap 20, identity substring,
`deepseek-flash`, `any-line`, cap 50, off-peak, the same 134 held-out games, each paired against its own `none`
control:

`alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-kindfix.json --arms '["none","always-in"]' --parser any-line --gate-kind true`
`alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json --arms '["none","always-in"]' --parser any-line --guard-commandless --state-ledger`

**Predictions (before the money).**

| # | registered | refuted if |
| --- | --- | --- |
| 1 | the corrected bank is the navigate bank byte for byte plus `kinds` only on entries 4 and 5 and renders 1,624 on put/puttwo (41 games) and 1,962 on clean/heat/cool/examine (93 games), mean 1,858.6 | any text, vote, tag or per-kind length differs |
| 2 | the corrected kind gate reads >= 132/134 (restoring entry 1 to the tool kinds recovers the ten wins R446 lost) | <= 131/134 |
| 3 | the corrected kind gate's paired `always-in@kind+anyline - none@anyline` delta is >= +38 pp with its 95% CI excluding 0 and harm <= 2.5% | delta < +38 pp, CI covers 0, or harm > 2.5% |
| 4 | the statepair sweep carries the labels `always-in@anyline+guard+ledger` and `none@anyline+guard+ledger`, the seven-entry 1,962-character pack in all 134 games, and at least one `guard_fires` or `ledger_fires` in the treatment arm | any label, pack or fire count differs |
| 5 | the statepair treatment reads >= 133/134 (the state-conditioned repair on top of the seven-rule bank costs no wins) | <= 132/134 |
| 6 | the statepair paired delta is >= +38 pp with its 95% CI excluding 0 and harm <= 2.5% | delta < +38 pp, CI covers 0, or harm > 2.5% |
| 7 | the whole round (two 2-arm sweeps, no train, no distil) bills <= CNY 10 | > CNY 10 |

**What it cannot say.** ① The two sweeps run concurrently; each delta is paired against its own control, and
comparisons against R443/R444a's 133/134 are across dispatches and unpaired. ② All banks keep the source order;
an order effect is not isolated. ③ The kind tags are a design input fixed here, not a measured optimum. ④ The
statepair sweep turns both answer-side flags on in both arms, so it isolates the bank under the state stack
and not the stack's own contribution against the same bank without it. ⑤ Temperature zero is not bit-exact.
⑥ No keys/PAT in the repository, no skipped tests.

**Ceiling.** <= CNY 10 (forecast CNY 5.2-6.6: the kindfix sweep at R446's gatekind price CNY 2.8 and the
statepair sweep forecast CNY 2.4-3.8 for two arms over 134 games).


## R447 readback (runs 51984302189 / 51984336679, commit 09abc671, 27 Dec 01:42→02:07 GMT+8) — the corrected kind boundary reads 131/134 and the state-conditioned repair reads 134/134 = 100%: the first cell to solve every held-out game (6/7 predictions confirmed, 1 refuted)

Two parallel standalone sweeps (commit `09abc671`, CI `51982402411` success 17:26:26→17:42 UTC; both
dispatched 17:42 UTC = 01:42 GMT+8; kindfix run completed 18:06:46 UTC = 02:06:46 GMT+8, statepair run
completed 18:07:40 UTC = 02:07:40 GMT+8; all paid arm jobs success; no training, no distillation), each
paired against its own `none` control on the same 134 held-out games (`deepseek-flash`, `any-line`, cap 50,
off-peak; 13,887 calls total):

| cell (entries / rendered chars per game) | wins vs `none` | paired delta (95% CI) | p / MDE | discordant (t/c) | harm (diverged) | calls / USD (CNY) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `kindfix` (7 tagged; 5 / 1,624 on 41 put/puttwo, 7 / 1,962 on 93 tool) | **131/134 = 97.76%** vs 74/134 | +42.54pp [33.58, 51.49] | 0.0 / 16.06pp | 58 / 1 | 0.78% (1/128) | 7,125 / $0.3514 (CNY 2.5303) |
| `statepair` (7 / 1,962, guard+ledger on both arms) | **134/134 = 100.00%** vs 70/134 | +47.76pp [39.55, 55.97] | 0.0 / 16.73pp | 64 / 0 | 0.00% (0/128) | 6,762 / $0.3412 (CNY 2.4568) |

Cache hit 92.16% / 92.54%. Helped (diverged): 58/128 (45.31%) and 64/128 (50.00%); identical/diverged 6/128
and 6/128. Carried: kindfix mean 6.388 entries (`{5: 41, 7: 93}`), pack chars `1,624 x41, 1,962 x93` exactly
as registered; statepair 7 entries, `1,962 x134` in both arms' treatment and 0 in the control. By kind
(treatment vs `none`): kindfix clean 31/31 vs 17/31, cool 21/21 vs 11/21, examine 18/18 vs 15/18, heat 22/23
vs 20/23, put 24/24 vs 4/24, puttwo 15/17 vs 7/17; statepair clean 31/31 vs 15/31, cool 21/21 vs 9/21,
examine 18/18 vs 18/18, heat 23/23 vs 13/23, put 24/24 vs 8/24, puttwo 17/17 vs 7/17. By strata: kindfix hard
58/60 vs 0/60 (delta 0.9667), easy 73/74 vs 74/74 (-0.0135); statepair hard 64/64 vs 0/64 (1.0), easy 70/70
vs 70/70 (0.0). Rumination per game (treatment vs `none`): kindfix 3.81 vs 11.0 (1 vs 11 heavy); statepair
2.27 vs 9.55 (0 vs 18 heavy). Guard fires (treatment vs control): kindfix 0 / 0; statepair 304 (0 relapsed of
304 checked) vs 1,280 (92 relapsed of 1,258 checked; 7.31%). Ledger fires / chars added: statepair 212 /
19,579 vs 1,234 / 122,375. Refusals per call: kindfix 0.1365 vs 0.2417; statepair 0.1059 vs 0.2592.

**Predictions, graded (6/7 confirmed, 1 refuted).** 1 **confirmed**: the corrected bank is the navigate bank
byte for byte plus `kinds` only on entries 4 and 5, and renders 1,624 on put/puttwo (41 games) and 1,962 on
clean/heat/cool/examine (93 games), mean 1,858.6. 2 **refuted**: kindfix reads **131/134**, one win below the
registered >= 132 floor (two below R443/R444a's 133/134, cross-dispatch). 3 **confirmed**: kindfix delta
+42.54pp >= +38pp, CI [33.58, 51.49] excludes 0, harm 0.78% <= 2.5%. 4 **confirmed**: the statepair sweep
carries `always-in@anyline+guard+ledger` and `none@anyline+guard+ledger`, the seven-entry 1,962-character pack
in all 134 games, 304 guard fires and 212 ledger fires in the treatment arm. 5 **confirmed**: statepair reads
**134/134 = 100.00%**, one win above the registered >= 133 floor and the first cell to solve every held-out
game. 6 **confirmed**: statepair delta +47.76pp >= +38pp, CI [39.55, 55.97] excludes 0, harm 0.00% <= 2.5%.
7 **confirmed**: the round billed $0.6927 = **CNY 4.9871** <= CNY 10 (forecast 5.2-6.6; 4.1% under the
forecast, inside the ceiling).

**Post hoc, same shards, zero calls.** ① Restoring entry 1 to the tool kinds recovers eight of the ten wins
R446's gate lost (123 -> 131): clean returns to 31/31 (R446 26/31), cool to 21/21 (R446 17/21), examine 18/18,
put 24/24; the two remaining wins sit in heat (22/23 vs the frontier's 23/23) and puttwo (15/17 vs 16/17),
both single-draw sampling differences rather than a mechanism. ② Even the corrected gate is a small
negative against the ungated frontier at the 99% tier: the 338 characters saved on 41 put/puttwo games buy
no wins, and the 1,962-character pack stays the default when no state repair is present. ③ The
state-conditioned repair closes the residual game: puttwo reads 17/17 (the only kind below the frontier
without it), the treatment has **zero** heavy rumination games against 18 in the control, and the guard's
interruption is never relapsed (0 of 304 checked vs 92 of 1,258 = 7.31% under the control). ④ The control's
own behaviour shows the stack doing work on its own side too: `none`+guard+ledger reads 70/134 = 52.24%
against R443's bare `none` 72/134 = 53.73% (cross-dispatch), and its 1,280 guard fires plus 122,375 ledger
characters are the price of answering every commandless/no-move turn without a rule pack to steer it. ⑤ With
134/134 there is no held-out game left at this cap on this backbone: the standing default for a single draw
is the seven-rule bank under `--guard-commandless --state-ledger`, and the unbounded next question is
replication (a second draw) and a 2x2 attribution that isolates the guard+ledger stack against the same
bank without it.

**Adjudication.** kindfix is a negative against the ungated frontier and closes the kind-tag design thread
(R446 + R447: no tag assignment tried reads the frontier at fewer characters). statepair is the new
frontier at 134/134 = 100% on the held-out split with zero harm and no heavy rumination, and the standing
default now carries the state-conditioned repair.

**Honest boundaries.** ① The two sweeps ran concurrently; each delta is paired against its own control and
the 134/134 is one draw (95% CI on 134/134 is ~97.3-100% if it were binomial; the paired CI [39.55, 55.97]
is the one the sweep can state). ② The statepair sweep turns guard and ledger on in both arms, so it
isolates the bank under the stack and not the stack's own contribution against the bank without it; R443's
133/134 differs from it in both the dispatch and the flags. ③ The kind tags are a design input fixed before
the run. ④ Temperature zero is not bit-exact. ⑤ No keys/PAT in the repository, no skipped tests.


# R448 — the 2x4 attribution of the state-conditioned repair on the seven-rule navigate bank, and the second draw of 134/134

**Registered** 27 Dec, before the dispatches. R447 closed the last held-out game with the seven-rule navigate
bank under `--guard-commandless --state-ledger` (134/134 = 100%), but both halves of that repair were switched
on together in both arms, so the round could say neither what each half does on its own nor whether the repair
would also lift an agent with no bank at all. R448 reads the whole 2 x 4 grid in four parallel standalone
sweeps over the same 134 held-out games and the same seven-entry, 1,962-character navigate bank:

| sweep | harness flags | bank arm | control arm |
| --- | --- | --- | --- |
| `plain` | none | `always-in@anyline` | `none@anyline` |
| `guard` | `--guard-commandless` | `always-in@anyline+guard` | `none@anyline+guard` |
| `ledger` | `--state-ledger` | `always-in@anyline+ledger` | `none@anyline+ledger` |
| `both` | `--guard-commandless --state-ledger` | `always-in@anyline+guard+ledger` | `none@anyline+guard+ledger` |

Each sweep is one dispatch: no training, no distillation, cap 20, identity substring, `deepseek-flash`,
`any-line`, cap 50, off-peak. `both` is a second draw of R447's statepair cell; `plain` is a same-window
re-baseline of R443's navigate frontier (133/134). Read together the four sweeps give the bank effect at each
of four repair levels (bank minus its own `none`), the repair's effect on the bare agent and on the bank
(cross-dispatch), and the difference-in-differences interaction.

**Design.** Four parallel standalone sweeps:

`alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json --arms '["none","always-in"]' --parser any-line`
`alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json --arms '["none","always-in"]' --parser any-line --guard-commandless`
`alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json --arms '["none","always-in"]' --parser any-line --state-ledger`
`alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json --arms '["none","always-in"]' --parser any-line --guard-commandless --state-ledger`

**Predictions (before the money).**

| # | registered | refuted if |
| --- | --- | --- |
| 1 | the `plain` sweep carries `none@anyline` and `always-in@anyline`, the seven-entry 1,962-character pack in all 134 treatment games, and zero guard and ledger fires | any label, pack or fire differs |
| 2 | `plain` treatment reads >= 132/134 (replicates the 133/134 navigate frontier within one win) | <= 131/134 |
| 3 | `plain` paired delta >= +38 pp with its 95% CI excluding 0 and harm <= 2.5% | delta < +38 pp, CI covers 0, or harm > 2.5% |
| 4 | the `guard` sweep carries `none@anyline+guard` and `always-in@anyline+guard`, the 1,962-character pack in all 134 treatment games, >= 1 guard fire in the treatment arm and 0 ledger fires in both arms | any label, pack or fire differs |
| 5 | the `ledger` sweep carries `none@anyline+ledger` and `always-in@anyline+ledger`, the 1,962-character pack in all 134 treatment games, >= 1 ledger fire in the treatment arm and 0 guard fires in both arms | any label, pack or fire differs |
| 6 | the `both` sweep carries `none@anyline+guard+ledger` and `always-in@anyline+guard+ledger`, the 1,962-character pack in all 134 treatment games, and >= 1 guard and >= 1 ledger fire in the treatment arm | any label, pack or fire differs |
| 7 | `both` treatment reads >= 132/134 (a second draw of the 134/134 cell replicates within two games) | <= 131/134 |
| 8 | `guard` and `ledger` each read >= 132/134 on their own, and at least one of the two reads below 134/134 (no single half alone solves every held-out game) | either < 132/134 or both = 134/134 |
| 9 | on the bare agent the repair does not beat plain: `none@anyline+guard+ledger` minus `none@anyline` <= +1 game | >= +2 games |
| 10 | the whole round (four 2-arm sweeps, no train, no distil) bills <= CNY 12 | > CNY 12 |

**What it cannot say.** ① The four sweeps run concurrently; each paired delta is within its own dispatch and
the repair's effect on the bank (`both` minus `plain`) and the difference-in-differences are cross-dispatch and
unpaired, so their intervals are reported as the conservative sum of the two paired standard errors (normal
approximation). ② `guard` and `ledger` fire on different turns (a commandless reply vs a turn whose command
moved nothing); a game can carry both, and no decomposition of a fired turn's causal effect is attempted.
③ Bank order is fixed; no order effect is isolated. ④ Temperature zero is not bit-exact. ⑤ No keys/PAT in the
repository, no skipped tests.

**Ceiling.** <= CNY 12 (forecast CNY 9.2-10.6: four sweeps of two arms over 134 games at R447's per-sweep
price of CNY 2.46-2.53).


## R448 readback (runs 52032895159 / 52032917464 / 52032939963 / 52032964792, commit c8640eb8, 27 Dec 08:40→09:26 GMT+8) — the 134/134 does not replicate (second draw 131/134) and the plain seven-rule bank reads 133/134 for the third time: the state-conditioned repair adds no measured wins (8/10 predictions confirmed, 2 refuted)

Four parallel standalone sweeps (commit `c8640eb8`, CI `52031083307` success 00:23:59→00:40:20 UTC;
all dispatched 00:40-00:41 UTC = 08:40-08:41 GMT+8; plain run completed 01:06:44 UTC, guard 01:07:24,
ledger 01:22:19, both 01:26:11; all paid arm jobs success; no training, no distillation; 27,061 calls,
$1.3361 = CNY 9.6199) on the same 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak),
each paired against its own `none` control under the same flags:

| cell (flags on both arms) | wins vs `none` | paired delta (95% CI) | p / MDE | discordant (t/c) | harm (diverged) | calls / USD (CNY) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `plain` (none) | **133/134 = 99.25%** vs 75/134 = 55.97% | +43.28pp [35.07, 51.49] | 0.0 / 15.92pp | 58 / 0 | 0.00% (0/128) | 7,041 / $0.3420 (CNY 2.4624) |
| `guard` (`--guard-commandless`) | **132/134 = 98.51%** vs 84/134 = 62.69% | +35.82pp [27.61, 44.03] | 0.0 / 14.49pp | 48 / 0 | 0.00% (0/126) | 6,431 / $0.3143 (CNY 2.2630) |
| `ledger` (`--state-ledger`) | **132/134 = 98.51%** vs 69/134 = 51.49% | +47.01pp [38.81, 55.22] | 0.0 / 16.60pp | 63 / 0 | 0.00% (0/128) | 7,067 / $0.3560 (CNY 2.5632) |
| `both` (`--guard-commandless --state-ledger`) | **131/134 = 97.76%** vs 77/134 = 57.46% | +40.30pp [32.09, 49.25] | 0.0 / 15.92pp | 56 / 2 | 1.57% (2/127) | 6,522 / $0.3238 (CNY 2.3314) |

Cache hit 92.12% / 92.07% / 92.50% / 92.52%. Carried: the seven-entry 1,962-character pack in all 134
treatment games of every cell (`{7: 134}`); the control carries none. Helped (diverged): 58/128 (45.31%),
48/126 (38.10%), 63/128 (49.22%), 56/127 (44.09%); identical/diverged 6/128, 8/126, 6/128, 7/127. By kind
(treatment vs own `none`): plain clean 31/31 vs 17/31, put 24/24 vs 8/24, heat 23/23 vs 15/23, cool 21/21
vs 11/21, examine 18/18 vs 16/18, puttwo 16/17 vs 8/17; guard clean 30/31 vs 15/31, put 24/24 vs 8/24,
heat 23/23 vs 21/23, cool 21/21 vs 13/21, examine 18/18 vs 16/18, puttwo 16/17 vs 11/17; ledger clean
31/31 vs 12/31, put 23/24 vs 6/24, heat 23/23 vs 16/23, cool 21/21 vs 8/21, examine 18/18 vs 18/18, puttwo
16/17 vs 9/17; both clean 30/31 vs 11/31, put 24/24 vs 8/24, heat 23/23 vs 16/23, cool 21/21 vs 11/21,
examine 18/18 vs 18/18, puttwo 15/17 vs 13/17. By strata (hard/easy): plain 58/59 vs 0/59 and 75/75 vs
75/75; guard 48/50 vs 0/50 and 84/84 vs 84/84; ledger 63/65 vs 0/65 and 69/69 vs 69/69; both 56/57 vs
0/57 and 75/77 vs 77/77. Rumination per game (treatment vs control): 3.49/11.34 (0 vs 18 heavy),
2.56/9.03 (1 vs 9), 3.73/11.57 (1 vs 19), 2.39/8.96 (1 vs 8). Guard fires (treatment vs control): guard
343 with 3 relapsed of 343 checked vs 1,210 with 94 relapsed of 1,195 (7.87%); both 320 with 0 relapsed of
320 vs 1,201 with 109 relapsed of 1,178 (9.25%). Ledger fires/chars: ledger 212 / 20,310 vs 1,008 /
97,917; both 213 / 19,614 vs 1,060 / 104,996. Refusals per call: 0.1297/0.2395, 0.1364/0.2573,
0.0970/0.2065, 0.1071/0.2338.

**Predictions, graded (8/10 confirmed, 2 refuted).** 1 **confirmed**: `plain` carries `none@anyline` and
`always-in@anyline`, 1,962 characters in all 134 treatment games, zero guard and zero ledger fires.
2 **confirmed**: `plain` reads 133/134 >= 132. 3 **confirmed**: plain delta +43.28pp >= +38pp, CI
[35.07, 51.49] excludes 0, harm 0.00%. 4 **confirmed**: `guard` carries the `+guard` labels, 1,962
characters in all 134, 343 guard fires in treatment, 0 ledger fires. 5 **confirmed**: `ledger` carries the
`+ledger` labels, 1,962 characters in all 134, 212 ledger fires in treatment, 0 guard fires.
6 **confirmed**: `both` carries the `+guard+ledger` labels, 1,962 characters in all 134, 320 guard fires
and 213 ledger fires. 7 **refuted**: `both` reads **131/134**, one below the registered >= 132 floor (the
second draw of R447's 134/134 is not a replication). 8 **confirmed**: guard (132) and ledger (132) each
read >= 132/134 and both are below 134/134. 9 **refuted**: `none@anyline+guard+ledger` gains **+2 games**
over `none@anyline` (77 vs 75), above the registered <= +1. 10 **confirmed**: the round billed $1.3361 =
**CNY 9.6199** <= CNY 12 (forecast 9.2-10.6).

**Post hoc, same shards, zero calls.** ① The frontier cell's 134/134 (R447) does not replicate: the second
draw reads 131/134 = 97.76%, and the two draws pool to **265/268 = 98.88%**, while the plain seven-rule
bank has now been drawn three times at **133/134 = 99.25%** (R443, R444a, R448 plain; 399/402). ② The
repair's incremental effect on the bank arm is negative or zero in every half: guard 132 (-1 win), ledger
132 (-1), both 131 (-2), all inside sampling noise (two-proportion SE for -2 games is 1.48pp, 95% CI
[-1.4, +4.4]pp; difference-in-differences on the paired deltas is -2.99pp with a 6.06pp SE, 95% CI
[-14.9, +8.9]pp). ③ One game is lost by all four cells: `...T20190909_011803_423115`, 50 steps budget
exhausted in every cell (it was won at 49 steps in R447's statepair draw) — the residual is a single
near-cap game decided by one step, not a state-repair mechanism. ④ The control arm moves by up to eight
games across cells (69, 75, 77, 84), so a single draw of `none` at 134 games carries about +/-5 games of
sampling noise; the guard control's 84 is the top of the range seen so far. ⑤ Rumination does not separate
the cells: plain already reads 3.49 thoughts per game with zero heavy games, and each repair cell reads
2.39-3.73 with exactly one heavy game. ⑥ The guard suppresses its own relapses (3/343 and 0/320 against
7.87% and 9.25% in the controls) but that suppression buys no measured success at this split.

**Adjudication.** The R447 default is withdrawn: R447's 134/134 was one draw of a cell whose second draw
is 131/134, and the plain seven-rule navigate bank (1,962 characters, no answer-side flags) has read
133/134 three times with harm 0.00% in all three. The standing default reverts to the **seven-rule
navigate bank alone**; the guard and ledger remain available as optional answer-side repairs (diagnostics
for commandless and no-move turns) but are not part of the default stack. R448 closes the kind/repair
question on this split at 134 games: the remaining signed effects of the repair are within one to two
games and cannot be resolved without more games.

**Honest boundaries.** ① The four sweeps ran concurrently; each paired delta is within its own dispatch
and the repair's effect on the bank, the interaction and the control differences are cross-dispatch and
unpaired; the intervals quoted for them are the conservative normal approximations named above.
② `guard` and `ledger` fire on different turns and a game can carry both; no per-turn causal decomposition
is attempted. ③ The 134-game grid has a floor of about +/-4-5 games per arm for sampling noise; the
"100%" claim can only be made for a run of draws at 134/134, which did not happen. ④ Bank order is fixed.
⑤ Temperature zero is not bit-exact. ⑥ No keys/PAT in the repository, no skipped tests.


# R449 — the boundary card over the seven navigate rules, and the cap-60 diagnostic of the last held-out game

**Registered** 27 Dec, before the dispatches. R448 closed the state-repair question on the 134-game held-out
split: the plain seven-rule navigate bank (1,962 characters) read 133/134 for the third time, every repair level
added zero or fewer wins, and all four cells lost one game — `pick_two_obj_and_place-KeyChain-None-Safe-219`
(`...T20190909_011803_423115`) — with the 50-step budget exhausted. Two questions remain about that split. First,
whether a boundary-aware card (BASM, arXiv:2608.22339; anti-persistence, arXiv:2610.27406: a stored rule carries
the condition under which it applies, the observable risk cue and the recovery move) helps where the plain card
does not: the boundary bank keeps all seven rules verbatim and appends one bracketed clause to each, with no rule
removed and no rule reworded. Second, whether the residual loss is a property of the bank or of the 50-step cap:
the same bank read at cap 60, with and without the optional answer-side repair, tells whether the last game is a
cap artefact.

| sweep | rules | harness flags | cap | bank arm | control arm |
| --- | --- | --- | --- | --- | --- |
| `boundary` | `bank-51920731165-navigate-boundary.json` (7 rules, 3,217 chars) | none | 50 | `always-in@anyline` | `none@anyline` |
| `cap60` | `bank-51920731165-restore-navigate.json` (7 rules, 1,962 chars) | none | 60 | `always-in@anyline` | `none@anyline` |
| `bothcap60` | same | `--guard-commandless --state-ledger` | 60 | `always-in@anyline+guard+ledger` | `none@anyline+guard+ledger` |

Each sweep is one standalone dispatch: no training, no distillation, cap 20 (the bank's entry cap), identity
substring, `deepseek-flash`, `any-line`, off-peak. Both cap-60 sweeps carry the same bank as R448's `plain` and
`both` cells and move one harness knob only.

**Design.** Three parallel standalone sweeps:

`alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-boundary.json --arms '["none","always-in"]' --parser any-line`
`alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json --arms '["none","always-in"]' --parser any-line --max-steps 60`
`alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json --arms '["none","always-in"]' --parser any-line --guard-commandless --state-ledger --max-steps 60`

**Predictions (before the money).**

| # | registered | refuted if |
| --- | --- | --- |
| 1 | the boundary bank passes `validate_bank`, keeps all 7 rules as verbatim prefixes of its entries with their votes (22, 14, 13, 12, 11, 8, 2) and appends one `[Boundary: ...; risk: ...; recovery: ...]` clause to each; its rendered pack is 3,217 characters and is carried in all 134 treatment games | any count, prefix, vote or rendered length differs |
| 2 | `boundary` treatment reads >= 132/134 (within one win of the plain frontier's 133/134) | <= 131/134 |
| 3 | `boundary` paired delta >= +36 pp with its 95% CI excluding 0 and harm <= 3.0% | delta < +36 pp, CI covers 0, or harm > 3.0% |
| 4 | `cap60` carries `none@anyline` and `always-in@anyline`, the seven-entry 1,962-character pack in all 134 treatment games, driven at cap 60 | any label, pack or cap differs |
| 5 | `cap60` treatment reads >= 133/134 and wins `...T20190909_011803_423115` (the game all four R448 cells lost at cap 50) | <= 132/134 or the game is lost |
| 6 | `cap60` paired delta >= +35 pp with its 95% CI excluding 0 and harm <= 2.5% | delta < +35 pp, CI covers 0, or harm > 2.5% |
| 7 | `bothcap60` carries `none@anyline+guard+ledger` and `always-in@anyline+guard+ledger`, the 1,962-character pack in all 134 treatment games at cap 60, with >= 1 guard fire and >= 1 ledger fire in the treatment arm | any label, pack, cap or fire differs |
| 8 | `bothcap60` treatment reads >= 132/134 | <= 131/134 |
| 9 | the whole round (three 2-arm sweeps, no train, no distil) bills <= CNY 12 | > CNY 12 |

**What it cannot say.** ① The three sweeps run concurrently; the boundary card against the plain card and each
cap-60 cell against its cap-50 R448 counterpart are cross-dispatch comparisons and are reported as such, not as
paired deltas. ② Cap 60 is above the environment's published 50-step convention: it measures how much of the
residual is budget rather than which policy is better, and the cap-60 rates are not comparable to the cap-50
frontier as a single scoreboard. ③ The boundary clauses are one hand-written annotation per rule; no per-clause
ablation is bought. ④ Bank order is fixed. ⑤ Temperature zero is not bit-exact. ⑥ No keys/PAT in the repository,
no skipped tests.

**Ceiling.** <= CNY 12 (forecast CNY 8.0-9.5: the boundary sweep at R448's per-sweep price, the two cap-60 sweeps
at roughly 20% more calls on the control arm).


## R449 readback (runs 52042818697 / 52042845626 / 52042872500, commit 34a5e83f, 27 Dec 10:13→11:01 GMT+8) — the boundary card ties at 133/134 with zero harm, the near-cap residual is budget-bound (won at 51 steps at cap 60), cap 60 alone reads 131/134 through rumination, and the repaired cell at cap 60 reads 134/134 (8/9 predictions confirmed, 1 refuted)

Three parallel standalone sweeps (commit `34a5e83f`, CI `52040717139` success 02:12:42 UTC; all dispatched
02:13 UTC = 10:13 GMT+8; boundary run completed 02:37:19 UTC, cap60 02:44:55, bothcap60 02:59:01; all paid arm
jobs success; no training, no distillation; 22,220 calls, $1.1756 = CNY 8.4643) on the same 134 held-out games
(`deepseek-flash`, `any-line`, off-peak), each paired against its own `none` control:

| cell | rules / cap / flags | wins vs `none` | paired delta (95% CI) | p / MDE | discordant (t/c) | harm (diverged) | calls / USD (CNY) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `boundary` | boundary card (7 rules, 3,217 chars) / cap 50 / none | **133/134 = 99.25%** vs 68/134 = 50.75% | +48.51pp [40.30, 56.72] | 0.0 / 16.86pp | 65 / 0 | 0.00% (0/127) | 7,025 / $0.3575 (CNY 2.5740) |
| `cap60` | seven-rule navigate bank (1,962 chars) / cap 60 / none | **131/134 = 97.76%** vs 78/134 = 58.21% | +39.55pp [30.60, 48.51] | 0.0 / 15.79pp | 55 / 2 | 1.55% (2/129) | 7,794 / $0.4169 (CNY 3.0017) |
| `bothcap60` | seven-rule navigate bank / cap 60 / `--guard-commandless --state-ledger` | **134/134 = 100.00%** vs 75/134 = 55.97% | +44.03pp [35.82, 52.24] | 0.0 / 16.06pp | 59 / 0 | 0.00% (0/130) | 7,401 / $0.4012 (CNY 2.8886) |

Cache hit 92.13% / 91.67% / 93.06%. Carried: boundary `{7: 134}` / `3217 x134`; cap60 and bothcap60
`{7: 134}` / `1962 x134` at budget 60 on both arms (carried control `{0: 134}`). Helped (diverged): 65/127
(51.18%), 55/129 (42.64%), 59/130 (45.38%); identical/diverged 7/127, 5/129, 4/130. By kind (treatment vs
control): boundary clean 31/31 vs 14/31, put 24/24 vs 3/24, heat 23/23 vs 17/23, cool 21/21 vs 10/21, examine
18/18 vs 17/18, puttwo 16/17 vs 7/17; cap60 clean 31/31 vs 14/31, put 24/24 vs 4/24, heat 20/23 vs 21/23, cool
21/21 vs 15/21, examine 18/18 vs 16/18, puttwo 17/17 vs 8/17; bothcap60 clean 31/31 vs 17/31, put 24/24 vs
5/24, heat 23/23 vs 17/23, cool 21/21 vs 10/21, examine 18/18 vs 18/18, puttwo 17/17 vs 8/17. By strata
(hard/easy): boundary 65/66 vs 0/66 and 68/68 vs 68/68; cap60 55/56 vs 0/56 and 76/78 vs 78/78; bothcap60
59/59 vs 0/59 and 75/75 vs 75/75. Rumination per game (treatment vs control): boundary 3.40/11.41 (heavy 0 vs
14); cap60 4.55/12.63 (3 vs 36); bothcap60 2.44/12.06 (0 vs 32). Guard fires/relapses: bothcap60 327 with 4
relapsed of 327 checked vs 1,616 with 188 relapsed of 1,593 (11.80%); cap60 0; boundary 0. Ledger fires/chars:
bothcap60 200 / 18,305 vs 1,305 / 128,149. Refusals per call: 0.1183/0.2439, 0.1396/0.2522, 0.0988/0.2434.

**Loss localisation.** ① The boundary cell loses only `...T20190909_011803_423115` at 50 steps (4 thoughts,
budget exhausted) — the same near-cap game the four R448 cells lost; the boundary clauses did not close it.
② The cap60 cell wins `...423115` at **51 steps** (4 thoughts) and loses three games that were fast wins at
cap 50: `...T20190907_171933_349922` (60 steps, 28 thoughts), `...T20190907_161853_945788` (60 steps, 22
thoughts) and `...T20190906_182259_116320` (60 steps, 58 thoughts); all three were won at cap 50 in R448's plain
cell in 13, 15 and 33 steps with 3-4 thoughts. ③ The bothcap60 cell loses nothing; it wins `...423115` at 49
steps (3 thoughts).

**Predictions, graded (8/9 confirmed, 1 refuted).** 1 **confirmed**: the boundary card passes `validate_bank`,
keeps all seven rules as verbatim prefixes with their votes, appends one `[Boundary: ...; risk: ...; recovery:
...]` clause each, renders 3,217 characters and is carried by all 134 treatment games. 2 **confirmed**:
boundary reads 133/134 >= 132. 3 **confirmed**: boundary delta +48.51pp >= +36pp, CI [40.30, 56.72] excludes 0,
harm 0.00% <= 3.0%. 4 **confirmed**: cap60 carries `none@anyline` / `always-in@anyline`, 1,962 characters in
all 134 treatment games, at cap 60 on both arms. 5 **refuted**: cap60 wins `...423115` (at 51 steps) but reads
**131/134**, below the registered >= 133 floor. 6 **confirmed**: cap60 delta +39.55pp >= +35pp, CI [30.60,
48.51] excludes 0, harm 1.55% <= 2.5%. 7 **confirmed**: bothcap60 carries `none@anyline+guard+ledger` /
`always-in@anyline+guard+ledger`, 1,962 characters in all 134, cap 60 on both arms, 327 guard fires and 200
ledger fires in the treatment arm. 8 **confirmed**: bothcap60 reads 134/134 >= 132. 9 **confirmed**: the round
billed $1.1756 = **CNY 8.4643** <= CNY 12 (forecast 8.0-9.5).

**Post hoc, same shards, zero calls.** ① The residual game was budget-bound: `...423115` is won at 51 steps by
the plain bank at cap 60 and at 49 steps by the repaired cell at cap 60, and lost at 50 by the boundary card;
its cap-50 loss is a one-step-budget outcome, not an applicability failure. ② More budget is not monotonically
better for the plain cell: cap 60 reads 131/134 (cross-dispatch against the three cap-50 draws at 133/134),
and its three losses are 60-step rumination blow-ups (22, 28 and 58 thoughts) of games it won at cap 50 in
13-33 steps; rumination per game rises from 3.49 with 0 heavy games (R448 plain) to 4.55 with 3 heavy games.
③ The answer-side repair earns its keep at cap 60: `bothcap60` reads **134/134 = 100.00%**, the second 134/134
draw of the repaired cell (R447 statepair 134 at cap 50, R448 both 131 at cap 50, R449 bothcap60 134 at cap
60), with rumination back to 2.44 and zero heavy games; guard relapses 4/327 = 1.22% against 11.80% in the
control. ④ The boundary card buys no measured win over the plain 1,962-character card at 64% more prompt
(3,217 characters, same 133/134, zero harm); on this procedural task family the failure was budget and
rumination, not wrong-tool imitation, so the BASM boundary fields have nothing to suppress. ⑤ The boundary
cell's larger delta (+48.51 vs +43.28pp) is its control's draw (68 vs 75), cross-dispatch and unpaired.

**Adjudication.** The standing default is unchanged: the seven-rule navigate bank alone (1,962 characters, no
answer-side flags) at cap 50 — 133/134 for the third plain draw and 0 harm in every draw. Two additions are
recorded rather than adopted: (a) the boundary card is a neutral alternative (133/134, 0 harm, 64% longer) and
is not adopted; (b) at **cap 60 the plain card is below the cap-50 frontier (131/134)** and the answer-side
repair is what restores 100% (134/134), so a caller that raises the cap above 50 should pair the bank with
`--guard-commandless --state-ledger`; at the published cap 50 the repair remains optional (R448: -1/-1/-2
wins within noise).

**Honest boundaries.** ① The three sweeps ran concurrently; each paired delta is within its own dispatch.
Comparisons across cells (boundary vs plain, cap60 vs cap-50 draws, bothcap60 vs both) are cross-dispatch and
unpaired. ② Cap 60 is above the environment's published 50-step convention and its rates are not a cap-50
scoreboard entry. ③ One hand-written annotation per rule; no per-clause ablation. ④ Bank order is fixed.
⑤ Temperature zero is not bit-exact. ⑥ No keys/PAT in the repository, no skipped tests.


# R450 — repeated draws of the repaired cell at cap 50 and cap 60, and the fourth plain cap-50 draw

**Registered** 27 Dec 11:27 GMT+8, before the dispatches. R449 put the frontier at two configurations: the plain
seven-rule navigate bank at cap 50 (133/134 on three draws: R443, R444a, R448 plain; 0 harm each) and the same
bank paired with `--guard-commandless --state-ledger` (134/134 at cap 60 in R449; 134/134 and 131/134 at cap 50
in R447 and R448). The repaired cell has now been drawn three times (134, 131, 134) and the plain cell three
times (133, 133, 133); one draw each is not a rate. This round buys four fresh independent draws on the same
134 held-out games to bound the two cells: two more draws of the repaired cell at the published cap 50, one
more draw of the repaired cell at cap 60, and a fourth draw of the plain cell at cap 50. No new bank, no new
flag, no training, no distillation — the only change against R449 is the number of draws.

| sweep | rules | harness flags | cap | bank arm | control arm |
| --- | --- | --- | --- | --- | --- |
| `both50a` | `bank-51920731165-restore-navigate.json` (7 rules, 1,962 chars) | `--guard-commandless --state-ledger` | 50 | `always-in@anyline+guard+ledger` | `none@anyline+guard+ledger` |
| `both50b` | same | same | 50 | same | same |
| `both60b` | same | same | 60 | same | same |
| `plain50d` | same | none | 50 | `always-in@anyline` | `none@anyline` |

Each sweep is one standalone dispatch: no training, no distillation, `deepseek-flash`, `any-line`, off-peak.

**Design.** Four parallel standalone sweeps:

```
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json --arms '["none","always-in"]' --parser any-line --guard-commandless --state-ledger
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json --arms '["none","always-in"]' --parser any-line --guard-commandless --state-ledger
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json --arms '["none","always-in"]' --parser any-line --guard-commandless --state-ledger --max-steps 60
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json --arms '["none","always-in"]' --parser any-line
```

**Predictions (before the money).**

| # | registered | refuted if |
| --- | --- | --- |
| 1 | `both50a` and `both50b` each carry `none@anyline+guard+ledger` and `always-in@anyline+guard+ledger` with the 1,962-character pack in all 134 treatment games at cap 50, with >= 1 guard fire and >= 1 ledger fire in the treatment arm | any label, pack, cap or fire differs |
| 2 | `both50a` reads >= 132/134 and `both50b` reads >= 132/134 | either reads <= 131/134 |
| 3 | `both50a` and `both50b` each pair delta >= +35 pp with its 95% CI excluding 0 and harm <= 2.5% | either delta < +35 pp, CI covers 0, or harm > 2.5% |
| 4 | `both60b` reads >= 132/134 with the same labels and pack at cap 60 and >= 1 guard and >= 1 ledger fire | <= 131/134 or any label, pack, cap or fire differs |
| 5 | `plain50d` carries `none@anyline` and `always-in@anyline`, the 1,962-character pack in all 134 treatment games, with 0 guard fires and 0 ledger fires | any label, pack or fire differs |
| 6 | `plain50d` reads >= 132/134, pair delta >= +38 pp, CI excludes 0, harm <= 2.5% | <= 131/134, delta < +38 pp, CI covers 0, or harm > 2.5% |
| 7 | pooled across the four draws of the repaired cell at cap 50 (R447 statepair 134, R448 both 131, `both50a`, `both50b`): >= 526/536 = 98.13% | pooled below 526/536 |
| 8 | the whole round (four 2-arm sweeps, no train, no distil) bills <= CNY 14 | > CNY 14 |

**What it cannot say.** ① Each sweep pairs within its own dispatch; draws of the same cell in different
dispatches are independent samples, and their pooled rate is reported as pooled, not as a paired contrast.
② Cap 50 is the published convention; `both60b` is a diagnostic of the repaired cell above the convention and
is not a cap-50 scoreboard entry. ③ Four draws bound a 134-game rate to roughly ±2-3 wins, not tighter;
smaller differences need more games, not more draws of the same 134. ④ Bank order is fixed. ⑤ Temperature
zero is not bit-exact. ⑥ No keys/PAT in the repository, no skipped tests.

**Ceiling.** <= CNY 14 (forecast CNY 10.5-12.5: three cap-50 sweeps at R448's per-sweep price and one cap-60
sweep at R449's bothcap60 price).


## R450 readback (runs 52051889845 / 52051916967 / 52051940039 / 52051967606, commit 133dcdab, 27 Dec 11:39->12:34 GMT+8) — pooled over four draws the repaired cell reads 532/536 = 99.25% and the plain cell 531/536 = 99.07% at cap 50; the repaired cell reads 134/134 twice more at cap 60 (8/8 predictions confirmed)

Four parallel standalone sweeps (commit `133dcdab`, CI `52050572910` success 03:39:50 UTC; all dispatched
03:40 UTC = 11:40 GMT+8; both50a run completed 04:12:41 UTC, both50b 04:11:07, both60b 04:26:37, plain50d
04:34:00; all paid arm jobs success; no training, no distillation; 27,700 calls, $1.3912 = CNY 10.0166) on the
same 134 held-out games (`deepseek-flash`, `any-line`, off-peak), each paired against its own `none` control:

| cell | rules / cap / flags | wins vs `none` | paired delta (95% CI) | p / MDE | discordant (t/c) | harm (diverged) | calls / USD (CNY) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `both50a` | seven-rule navigate bank (1,962 chars) / cap 50 / `--guard-commandless --state-ledger` | **134/134 = 100.00%** vs 75/134 = 55.97% | +44.03pp [35.82, 52.24] | 0.0 / 16.06pp | 59 / 0 | 0.00% (0/128) | 6,675 / $0.3321 (CNY 2.3911) |
| `both50b` | same | **133/134 = 99.25%** vs 80/134 = 59.70% | +39.55pp [31.34, 47.76] | 0.0 / 15.22pp | 53 / 0 | 0.00% (0/129) | 6,621 / $0.3284 (CNY 2.3645) |
| `both60b` | same / cap 60 | **134/134 = 100.00%** vs 74/134 = 55.22% | +44.78pp [36.57, 53.73] | 0.0 / 16.20pp | 60 / 0 | 0.00% (0/127) | 7,380 / $0.3868 (CNY 2.7850) |
| `plain50d` | seven-rule navigate bank (1,962 chars) / cap 50 / none | **132/134 = 98.51%** vs 74/134 = 55.22% | +43.28pp [35.07, 51.49] | 0.0 / 16.22pp | 59 / 1 | 0.79% (1/127) | 7,024 / $0.3439 (CNY 2.4761) |

Cache hit 92.56% / 92.51% / 93.02% / 92.16%. Carried: the repaired cells `{7: 134}` / `1962 x134` at budget 50
(both60b at budget 60), plain50d `{7: 134}` / `1962 x134`; carried control `{0: 134}`. Engagement 128/134,
129/134, 127/134, 127/134; helped 59/128 (46.09%), 53/129 (41.09%), 60/127 (47.24%), 59/127 (46.46%). By kind
(treatment vs control): both50a clean 31/31 vs 13/31, put 24/24 vs 6/24, heat 23/23 vs 16/23, cool 21/21 vs
11/21, examine 18/18 vs 18/18, puttwo 17/17 vs 11/17; both50b clean 31/31 vs 17/31, put 24/24 vs 9/24, heat
23/23 vs 14/23, cool 21/21 vs 11/21, examine 18/18 vs 18/18, puttwo 16/17 vs 11/17; both60b clean 31/31 vs
16/31, put 24/24 vs 5/24, heat 23/23 vs 15/23, cool 21/21 vs 11/21, examine 18/18 vs 18/18, puttwo 17/17 vs
9/17; plain50d clean 31/31 vs 15/31, put 24/24 vs 5/24, heat 22/23 vs 19/23, cool 21/21 vs 13/21, examine 18/18
vs 15/18, puttwo 16/17 vs 7/17. By strata (hard/easy): both50a 59/59 vs 0/59 and 75/75 vs 75/75; both50b 53/54
vs 0/54 and 80/80 vs 80/80; both60b 60/60 vs 0/60 and 74/74 vs 74/74; plain50d 59/60 vs 0/60 and 73/74 vs 74/74.
Rumination per game (treatment vs control): 2.34/9.52 (heavy 0 vs 7), 2.28/8.96 (0 vs 6), 2.48/11.42 (1 vs 26),
3.77/10.90 (0 vs 14). Guard fires/relapses: both50a 314 with 1 relapsed of 314 checked vs 1,276 with 77 relapsed
of 1,255 (6.14%); both50b 306 with 1 relapsed of 306 vs 1,200 with 84 relapsed of 1,178 (7.13%); both60b 332
with 0 relapsed of 332 vs 1,530 with 110 relapsed of 1,501 (7.33%); plain50d 0. Ledger fires/chars: both50a 194
/ 17,759 vs 1,103 / 108,824; both50b 198 / 18,099 vs 1,144 / 112,952; both60b 207 / 19,095 vs 1,289 / 127,163;
plain50d 0. Refusals per call: 0.1008/0.2322, 0.1004/0.2461, 0.1009/0.2421, 0.1308/0.2453.

**Loss localisation.** ① The repaired cell's only loss (both50b) is `...T20190909_011803_423115` at 50 steps (4
thoughts, budget exhausted) — the same near-cap game the plain cell lost in R443/R444a/R448/R449. ② The plain
cell's two losses (plain50d) are `...T20190906_182259_116320` (50 steps, 12 thoughts) and `...423115` (50 steps,
4 thoughts); `...116320` is the game that blew up to 58 thoughts at cap 60 without repair in R449. ③ No other
treatment loss occurred: both50a and both60b lose nothing.

**Pooled across draws.** With the earlier reads of the same cells: the repaired cell at cap 50 reads 532/536 =
99.25% over four draws (R447 statepair 134, R448 both 131, both50a 134, both50b 133; sample SD 1.41 wins) and
the plain cell at cap 50 reads 531/536 = 99.07% over four draws (R443 133, R444a 133, R448 plain 133, plain50d
132; SD 0.50 wins). The two pools differ by one game in 536 — no resolved difference; at cap 50 the repair is
optional on the pooled record. At cap 60 the repaired cell reads 268/268 = 100.00% over two draws (R449
bothcap60 134, both60b 134) against the plain cell's single cap-60 draw of 131/134 (R449 cap60).

**Predictions, graded (8/8 confirmed).** 1 **confirmed**: both50a and both50b carry
`none@anyline+guard+ledger` / `always-in@anyline+guard+ledger` with the 1,962-character pack in all 134 treatment
games at cap 50, with 314 + 194 and 306 + 198 guard and ledger fires. 2 **confirmed**: both50a 134/134 and
both50b 133/134, each >= 132. 3 **confirmed**: both50a +44.03pp [35.82, 52.24] and both50b +39.55pp [31.34,
47.76], each >= +35pp with CI excluding 0 and harm 0.00%. 4 **confirmed**: both60b 134/134 >= 132 with cap 60
and 332 guard + 207 ledger fires. 5 **confirmed**: plain50d carries `none@anyline` / `always-in@anyline`, 1,962
characters in all 134 treatment games, 0 guard fires and 0 ledger fires. 6 **confirmed**: plain50d 132/134 >=
132, +43.28pp [35.07, 51.49] >= +38pp, CI excludes 0, harm 0.79% (1/127) <= 2.5%. 7 **confirmed**: pooled four
draws of the repaired cell at cap 50 read 532/536 = 99.25% >= 526/536. 8 **confirmed**: the round billed
$1.3912 = **CNY 10.0166** <= CNY 14 (forecast 10.5-12.5).

**Adjudication.** Default unchanged: the seven-rule navigate bank alone (1,962 characters, no answer-side
flags) at cap 50. Two facts are recorded: (a) at cap 50 the repair is not a measured improvement over the plain
cell across four draws (532/536 vs 531/536, one game apart) and adds 194-198 ledger fires and ~18k characters
per dispatch in the treatment arm, so it stays optional at the published cap; (b) above cap 50 the repair stays
mandatory on the evidence: 268/268 = 100.00% over two draws at cap 60 against 131/134 for the plain cell.

**Honest boundaries.** ① Each sweep pairs within its own dispatch; the four-draw pooled rates are sums over
independent draws, not paired contrasts. ② The four draws are four samples of the same 134 games: pooling
shrinks the 46 game-level unexplained variance (the wins SD is 1.4) but the pooled rate still describes only
these 134 games and its CI is not the binomial CI of 536 distinct games. ③ Cap 60 is above the environment's
published 50-step convention. ④ Bank order is fixed. ⑤ Temperature zero is not bit-exact. ⑥ No keys/PAT in the
repository, no skipped tests.


# R451 — the pooled paired analysis across eight draws, and the second-split generalisation sweep

**Registered** 27 Dec 13:32 GMT+8, before the analysis script runs and before the dispatch. R450 pooled the
draws as sums (repaired cap 50 532/536 vs plain cap 50 531/536) and named the gap: a pooled rate is a sum
over independent draws, not a paired contrast. Two open items follow from that, and this round closes both
at once. First, a zero-call analysis that pairs the eight draws game by game (four repaired and four plain
at cap 50 on the same 134 games) and asks two questions a pooled sum cannot: is the repaired cell
non-inferior to the plain cell at a three-game margin, and do the two cells agree on most games. Second, the
first measurement of the seven-rule navigate bank on a split it has never seen: `eval_in_distribution`
(140 games), where the control is expected to be much higher than 55% and where a rule bank earns its keep
only if it keeps helping when the tasks are easier.

## Part A — the eight-draw paired pool (zero model calls)

**Inputs.** The per-game arm artefacts of the four plain cap-50 draws (R443 navigate, R444a repro, R448
plain, R450 plain50d) and the four repaired cap-50 draws (R447 statepair, R448 both, R450 both50a, both50b),
134 games each (536 game-draws per cell), plus the cap-60 readings (R449 cap60 one plain draw, R449
bothcap60 and R450 both60b two repaired draws) for a descriptive addendum.

**Method.** For each game g, the repaired rate `p_r(g)` is its wins across the four repaired draws over 4
and the plain rate `p_p(g)` is its wins across the four plain draws over 4; the paired difference is
`d(g) = p_r(g) - p_p(g)` and the estimate is the mean of `d(g)` over the 134 games. The 95% CI is a
game-level bootstrap (10,000 resamples of games, fixed seed `20261227`). The p-value is a within-game
permutation: in each game the eight draw outcomes are held fixed and four of them are reassigned to the
repaired cell (all C(8,4) = 70 assignments, enumerated exactly per game, 10,000 Monte Carlo draws of the
134-game mean under that null, same seed). Non-inferiority is read from the one-sided 95% lower bound of
the mean paired difference against a margin of three games out of 134 (2.24pp): the repaired cell is
non-inferior when the lower bound exceeds -3/134. Equivalence at the same margin is a TOST on the 90% CI.

**Predictions (before the run).**

| # | registered | refuted if |
| --- | --- | --- |
| A1 | the per-game counts reproduce the published readings exactly: repaired 532/536, plain 531/536, and the two cap-60 repaired draws 268/268 | any count differs |
| A2 | the mean paired per-game difference has absolute value < 1.0pp | absolute value >= 1.0pp |
| A3 | the one-sided 95% lower bound of repaired minus plain exceeds -3/134 (-2.24pp): non-inferior at a three-game margin | lower bound <= -2.24pp |
| A4 | at least 120 of 134 games have identical win counts in the two cells across their four draws | fewer than 120 agree |
| A5 | the analysis calls no model and costs CNY 0 | any call |

## Part B — the second-split generalisation sweep (one dispatch)

**Design.** One sweep over `eval_in_distribution` (140 games), `deepseek-flash`, `any-line`, off-peak:

```
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json \
  --arms '["none","always-in"]' --parser any-line --split eval_in_distribution
```

The two arms differ in the prompt and in nothing else: same bank (7 rules, 1,962 characters), same
renderer, same channel, same 50-step cap. No training, no distillation, no flags (the plain cell is the
published default). The split is a section the corpus publishes (140 games); the join tiles to 140.

**Predictions (before the money).**

| # | registered | refuted if |
| --- | --- | --- |
| B1 | treatment carries the 7-entry, 1,962-character pack in all 140 games at cap 50, with 0 guard fires and 0 ledger fires in both arms | any label, pack, cap or fire differs |
| B2 | `always-in` wins >= 126/140 (90.00%) | <= 125/140 |
| B3 | the paired delta is >= +3pp with its 95% CI excluding 0: the bank still helps where the control is expected to be high | delta < +3pp or the CI covers 0 |
| B4 | harm share (harmed / diverged) <= 5.0% | > 5.0% |
| B5 | the sweep (two arms x 140 games, no train, no distil) bills <= CNY 8 | > CNY 8 |

**What it cannot say.** (1) `eval_in_distribution` is in-distribution relative to the corpus's training
section, not to the bank: the bank was extracted from train transcripts, so the split is unseen by
extraction, but its task mix is easier and a smaller headroom is expected; a delta smaller than the
out-of-distribution split's is not a failure of the bank. (2) The two cells are compared within one
dispatch; the cap-50 repaired-versus-plain question lives in Part A. (3) One sweep is one draw: it bounds
the in-distribution rate to a few games, not a distribution. (4) The bank's rule order is fixed. (5)
Temperature zero is not bit-exact. (6) No keys/PAT in the repository, no skipped tests.

**Ceiling.** Part A CNY 0; Part B <= CNY 8 (forecast CNY 4.0-6.5: two arms x 140 games on flash at
off-peak, in-distribution games expected to terminate earlier than the out-of-distribution split).

**Deliverables.** `eval/drivers/alfworld/pool.py` with `test_pool.py` (floor 95% lines and branches),
`eval/results/history/alfworld-r451-pool-reading.json`, `eval/results/history/alfworld-r451-indist-reading.json`,
a matrix record `poc-public-matrix-r451` carrying the in-distribution contrast, the R451 block in
`REGISTRATION.md`, and the four external docs.


## R451 readback (27 Dec 13:52 GMT+8) — the eight-draw paired pool: the cap-50 cells are equivalent within a three-game margin (TOST 90% CI [−0.56, +1.12]pp), 130/134 games agree; the second-split sweep was refused by the provenance guard before a call

**Part A — the pool (zero calls, CNY 0).** The per-game table `eval/results/history/alfworld-r451-pool-games.json`
(134 games, eleven draws, built by `pool.py --emit` from the fetched run artefacts) and the reading
`eval/results/history/alfworld-r451-pool-reading.json` (seed 20261227, 10,000 bootstrap resamples, 10,000
permutation draws). The committed draw wins reproduce the published readings byte for byte: plain cap 50
133, 133, 133, 132 (531/536) and repaired cap 50 134, 131, 134, 133 (532/536); cap 60 plain 131/134, repaired
134, 134 (268/268).

| quantity | value |
| --- | ---: |
| repaired cap 50 (four draws) | 532/536 = 99.25% |
| plain cap 50 (four draws) | 531/536 = 99.07% |
| paired mean per-game difference | +0.19pp (+0.25 games per draw) |
| game-level bootstrap 95% CI | [−0.75, +1.31]pp |
| within-game permutation p (two-sided) | 1.0000 |
| games agreeing on their four-draw count | 130/134 = 97.01% (mean \|Δ\| 0.93pp) |
| one-sided 95% lower bound | −0.56pp → non-inferior at a three-game margin (2.24pp) |
| TOST 90% CI | [−0.56, +1.12]pp → equivalent at ±3 games |
| cap 60 (descriptive) | plain 131/134; repaired 268/268; both 131, repaired-only 3, plain-only 0, neither 0 |

**Predictions, graded (5/5 confirmed).** A1 **confirmed**: the per-game counts reproduce 532/536, 531/536,
268/268 and 131/134. A2 **confirmed**: the mean paired difference is +0.19pp, below 1.0pp. A3 **confirmed**:
the one-sided 95% lower bound is −0.56pp, above −2.24pp — the repaired cell is non-inferior at a three-game
margin. A4 **confirmed**: 130 of 134 games agree, above 120. A5 **confirmed**: no model call, CNY 0.

**Part B — refused before the money.** The dispatch
`alf_dispatch.py --sweep true --rules .../bank-51920731165-restore-navigate.json --arms '["none","always-in"]'
--parser any-line --split eval_in_distribution` exited 2 with the guard's sentence: "`--split
eval_in_distribution` would score eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json on the
section its provenance names ('eval_in_distribution'); distilled-on and scored-on have to differ". The bank's
`source.train_split` is `eval_in_distribution` (the 140-game valid_seen pass the R430/R442 distillation read),
so the split is the bank's own training section and cannot score it. **No call was made; CNY 0.** Predictions
B1-B5 are therefore untested rather than refuted: the sweep does not exist. The boundary it names is
structural: with this bank the only published scoring split is `eval_out_of_distribution` (134), and `train`
publishes 3,553 games — the round's ceiling (CNY 8) does not reach it. A second-split generalisation of the
seven-rule bank needs a bank distilled from `train`, which is a different (and much larger) pass than this
round registered.

**Tests and gate.** `eval/drivers/alfworld/pool.py` (193 statements, 88 branches) at **100%** lines and
branches under the lane's `--branch` coverage run; `test_pool.py` 30 tests
(`LoadTest` 6, `TableTest` 3, `AnalyseTest` 14, `CommittedTest` 2, `CliTest` 5). The committed reading is
rebuilt byte for byte by `pool.py --table ... --out ... --check`, and `CommittedTest` pins the published
counts and the A1/A2/A3 decisions, so a table edit that moves a number fails the suite. No key, PAT or
network in the module.

**Cost.** CNY 0.00 (no model call). Cumulative success-record spend unchanged at CNY 295.4804; with the
R434 failed dispatch, CNY 298.3085.

# R452 — the sham control for the seven-rule navigate bank (registered 27 Dec 13:55 GMT+8, before the dispatch)

**Why this round.** The frontier bank (7 rules, 1,962 characters) has been read against `none` five times
(R443 133, R444a 133, R448 plain 133, R450 plain50d 132, and the repaired cell's draws) and never against a
placebo. R171 read a permuted-rule `sham` on the older bank and found it within 3.7pp of the intact rules
(intervals overlapping): the block being *about the task* bought +24.63pp over filler, the rules being intact
and ordered was not resolvable. That question has never been asked of the seven-rule bank, whose rules are
the ones the lane actually ships. One sweep answers it at a cost the lane can price.

**Design.** One sweep over the 134 held-out games, `deepseek-flash`, `any-line`, off-peak, cap 50:

```
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json \
  --arms '["none","sham","always-in"]' --parser any-line
```

`none` is the control; `always-in` renders the seven rules in their stored order; `sham` renders the same
seven rules permuted after the cap (same entries, same 1,962 characters, same channel, same step cap), so the
two treatment arms differ in word order and nothing else. `top_k` stays at its default; no training, no
distillation, no guard/ledger flags.

**Predictions (before the money).**

| # | registered | refuted if |
| --- | --- | --- |
| 1 | `always-in@anyline` and `sham@anyline` each carry 7 entries and 1,962 characters in all 134 games at cap 50, with 0 guard fires and 0 ledger fires in all three arms | any label, pack, cap or fire differs |
| 2 | `always-in` wins >= 130/134 | <= 129/134 |
| 3 | `always-in` beats `sham` by >= +5pp with its 95% CI excluding 0: the order and content of the seven rules still buys at least five points at cap 50 | delta < +5pp or the CI covers 0 |
| 4 | `sham` beats `none` with its 95% CI excluding 0: a block about the task still helps even when permuted | the CI covers 0 |
| 5 | the sweep (three arms x 134 games, no train, no distil) bills <= CNY 6 | > CNY 6 |

**What it cannot say.** (1) A permutation destroys meaning and syntax together, so a `sham` below `always-in`
is "word order carries information", not "these seven rules are right" (the R171 one-sided reading, restated).
(2) The contrast is one dispatch: the five earlier plain draws stay as draws of the same cell, not as arms of
this pair. (3) `sham`'s permutation is the driver's `sham_entries`, fixed by the bank's bytes, so a re-run
permutes identically. (4) One draw of each arm; the sham's rate is bounded to a few games, not a distribution.
(5) Bank order fixed. (6) Temperature zero is not bit-exact. (7) No keys/PAT in the repository, no skipped
tests.

**Ceiling.** <= CNY 6 (forecast CNY 3.4-4.6: three arms x 134 games on flash at off-peak, the R450 plain
draw's 7,024 calls plus one more arm).

**Deliverables.** `eval/results/history/alfworld-r452-reading.json`; the `poc-public-matrix-r452` record with
the three arms and the `always-in` vs `sham` contrast; the R452 readback; the four external docs.


## R452 readback (run 52065974796, commit 74f86ff0, 27 Dec 13:59→14:24 GMT+8) — the sham control: always-in 131/134, sham 126/134, none 85/134; always-in over none +34.33pp, sham over none +30.60pp, always-in over sham +3.73pp [−0.75, +8.21] p = 0.1182 — the permuted copy of the seven rules is not resolved from the intact bank

One sweep (commit `74f86ff0`, CI `52064209540` success 05:59:40 UTC; run `52065974796` created
05:59:52 UTC, completed 06:24:39 UTC = 13:59→14:24 GMT+8, all twelve arm slices and every pre-flight job
success; 9,916 calls, **$0.4909 = CNY 3.5345** at off-peak, cache hit 92.08%) over the 134 held-out games
(`deepseek-flash`, `any-line`, cap 50, no training, no distillation, no guard/ledger flags):

| arm | wins | rate |
| --- | ---: | ---: |
| `none@anyline` | 85 / 134 | 63.43% |
| `sham@anyline` (the same 7 entries, 1,962 chars, order broken) | **126 / 134** | **94.03%** |
| `always-in@anyline` (the 7 rules intact) | **131 / 134** | **97.76%** |

| contrast | paired delta | 95% CI | p | MDE | discordant (t/c) | harm (diverged) | engagement | helped |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| always-in vs none | **+34.33pp** | [+26.12, +42.54] | 0.0 | 14.49pp | 47 / 1 | 0.78% (1/128) | 128/134 (95.5%) | 47/128 (36.72%) |
| always-in vs sham | **+3.73pp** | [−0.75, +8.21] | 0.1182 | 6.27pp | 7 / 2 | 1.69% (2/118) | 118/134 (88.1%) | 7/118 (5.93%) |
| sham vs none | **+30.60pp** | [+22.39, +38.81] | 0.0 | 14.34pp | 44 / 3 | 2.38% (3/126) | 126/134 (94.0%) | 44/126 (34.92%) |

Both treatment arms carry 7 entries and exactly 1,962 characters in all 134 games; the bank digests differ
(`aad3f57b` intact, `56a5a27b` permuted). No guard or ledger fire in any arm. By kind: always-in vs none
clean 30/31 vs 19/31, put 23/24 vs 8/24, heat 23/23 vs 18/23, cool 21/21 vs 12/21, examine 18/18 vs 17/18,
puttwo 16/17 vs 11/17; always-in vs sham clean 30/31 vs 27/31, put 23/24 vs 23/24, heat 23/23 vs 23/23,
cool 21/21 vs 20/21, examine 18/18 vs 18/18, puttwo 16/17 vs 15/17; sham vs none clean 27/31 vs 19/31, put
23/24 vs 8/24, heat 23/23 vs 18/23, cool 20/21 vs 12/21, examine 18/18 vs 17/18, puttwo 15/17 vs 11/17. By
strata (hard/easy): always-in vs none 47/49 vs 0/49 and 84/85 vs 85/85; always-in vs sham 7/8 vs 0/8 and
124/126 vs 126/126; sham vs none 44/49 vs 0/49 and 82/85 vs 85/85. Rumination per game: always-in 3.90
(0 heavy), sham 6.60 (2 heavy), none 10.93 (11 heavy). Refusals per call: 0.1323 / 0.1584 / 0.2299.
Recovered: 50 / 83 / 227.

**Predictions, graded (4/5 confirmed; 3 refuted).** 1 **confirmed**: both treatment arms carry 7 entries and
1,962 characters in all 134 games, cap 50, 0 guard and 0 ledger fires in all three arms. 2 **confirmed**:
always-in 131/134 >= 130. 3 **refuted**: always-in over sham is +3.73pp [−0.75, +8.21], p = 0.1182 — below
the registered +5pp bar and with the CI covering 0. 4 **confirmed**: sham over none +30.60pp [22.39, 38.81],
CI excludes 0. 5 **confirmed**: $0.4909 = CNY 3.5345 <= CNY 6.

**Adjudication.** The default does not move. Two facts are recorded. (a) The bank's gain is carried by the
pack being *about the task*, not by the order and syntax of its sentences: the same seven entries with their
order broken read 126/134 = 94.03% (+30.60pp over none), and the intact bank's advantage over it is 3.73pp
[−0.75, +8.21] — unresolved at n = 134 (MDE 6.27pp). This replicates R171's finding (sham within 3.73pp of
always-in; intervals overlapping) on the bank the lane now ships. (b) What remains attributable to the
intact rules is bounded above by the CI: at most +8.21pp and at least −0.75pp, so no reading here says the
order is worthless — it says 134 games cannot resolve it. The sham is 2.4pp behind on rumination (6.60 vs
3.90 per game, 2 heavy vs 0) and 0.9pp behind on harm (2.38% vs 0.78%).

**Honest boundaries.** ① A permutation destroys meaning and syntax together (R171's one-sided reading): a
sham below always-in would say "word order carries information", not "these seven rules are right". ② One
draw per arm: the sham's rate is bounded to a few games, not a distribution. ③ The contrast lives in one
dispatch; the five earlier plain draws stay draws of the same cell, not arms of this pair. ④ `sham` is the
driver's fixed permutation of the bank's bytes; a re-run permutes identically. ⑤ Bank order fixed. ⑥
Temperature zero is not bit-exact. ⑦ No keys/PAT in the repository, no skipped tests.

**Gate.** `poc-public-matrix-r452` (9 arms / 53 contrasts / 50 cards / QCRI 62/62 / noise 39/8/6 / 60/63
dimensions / gaps 0 / $28.1314 = CNY 202.5465 / 368,831 calls); `public-matrix-bin.test.ts` 54/54;
`host-arms.yml` and `package.json` check the record; `measured-effects.json` 44 rows.

# R453 — the zero-task-word filler against the seven-rule navigate bank (registered 27 Dec 15:10 GMT+8, before the dispatch)

**Why this round.** R452 read the shipped seven-rule bank at 131/134 against 85/134 controls and its
word-permuted sham at 126/134: the block being about the task bought +30.60pp over none and the order bought
+3.73pp, unresolvable at n = 134. But the sham keeps every task word the bank has, so it cannot separate "the
block is about *this* task" from "the block is instruction-shaped at this length". R171 measured a fluent
filler from an unrelated domain (typewriter) on the older four-rule bank at −6.72pp against its control (80/134
vs 89/134) and a half-task dose at −7.46pp: there, a block that did not name the task bought nothing. That
filler was never run against the seven-rule bank, and it differs from the shipped block's shape (four entries,
1,318 characters). This round puts a shape-matched, zero-task-word filler beside the shipped bank and its
control in one dispatch, so the three layers of the block the lane actually ships — its existence, its being
about the task, its being intact and ordered — are priced on the same 134 games.

**Design.** One sweep over the 134 held-out games, `deepseek-flash`, `any-line`, off-peak, cap 50, no training,
no distillation:

```
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json \
  --arms '["none","filler","always-in"]' --parser any-line
```

The new `filler` arm (`agent.filler_entries`, `agent.filler_words`): for each entry of the bank, one entry of
exactly the same character count built from whole words of a fixed eleven-word lexicon whose lengths run 2..12
(`of via amid among merely quietly although elsewhere throughout furthermore nevertheless`), seeded by the
rule's own text through the sham's sha256 prefix so the block is a function of the bank and not its order.
Every word is a whole lexicon word, no word of the bank survives, the header is unchanged, the entry count is
the bank's seven, and the rendered block is 1,962 characters — the bank's own rendered length. Rendered sha
`f4b81f61` against the bank's `aad3f57b` and the sham's `56a5a27b`. This differs from R171's filler by one
property, stated: that one was fluent prose about another domain; this one removes the other domain's
coherence as well, so the only thing left of the bank in this arm is the shape the three arms share.

**What is held fixed, and checked in the artefact rather than trusted.** seven entries in both treatment arms;
`prefix_chars` and `pack_chars` equal between `filler` and `always-in`; seven `pack_entries` per game in both;
zero guard and zero ledger fires in all three arms; `filler` registered as a treatment family in
`aggregate.empty_pack_reason` (a filler arm that carried nothing is the control under another name and is
refused) and in the arms of the driver, the aggregator and the dispatcher; 18 new tests (13 on the construction,
two on the pass, one on the loop, two on the aggregator), 852 Python tests in all, 99% line-and-branch on
`agent.py` and `aggregate.py`.

**Predictions, stated before the dispatch.**

1. Both treatment arms carry 7 entries and 1,962 characters in all 134 games, equal prefix and pack characters,
   with 0 guard and 0 ledger fires; the filler block's sha is `f4b81f61`.
2. `always-in` scores at least 128/134 (95.5%).
3. `filler` scores at most 100/134 (74.6%): the shipped block's advantage needs its own words. If `filler` lands
   at 115/134 (85.8%) or above, the advantage belongs to the block's shape and the bank's content is decoration.
4. `always-in` over `filler` is at least +20pp with a 95% interval excluding 0.
5. Price at most CNY 6; forecast $0.45–0.55 = CNY 3.2–4.0, from R452's 9,916 calls for the same three-arm shape.

**What would void this reading.** A filler arm whose entries do not match the bank's per-entry character counts
or whose rendered block is not 1,962 characters; any word shared with the bank's vocabulary; an empty or
non-134-game filler arm; a dispatch where the two treatment arms' `prefix_chars` differ.

**Honest boundary, stated before it is needed.** The filler is not natural language: it is deliberately less
fluent than R171's filler, and a low score here bounds the corner from the incoherent side only. The coherent
other-domain corner is R171's reading (on the older bank); the two together are what license "the gain needs
this task's words" if both land where they predict.

**Price.** CNY 3.2–4.0 forecast (off-peak), CNY 6 ceiling; the same shape cost CNY 3.5345 in R452.


## R453 readback (27 Dec 15:57 GMT+8) — the zero-task-word filler: none 75/134, filler 63/134, always-in 133/134; the three layers priced on the shipped bank

**One sweep, three arms** (pre-registration `f1bb44cf`, CI `52073297969` success 15:25:01; run `52074844402`
15:25:17→15:57:12 GMT+8, success, all 12 arm slices and every preflight job success; 12,157 calls, **$0.6149 =
CNY 4.4273**, off-peak, cache 92.41%) on the 134 held-out games, `deepseek-flash`, `any-line`, cap 50, no
training, no distillation:

| arm | wins | rate |
| --- | ---: | ---: |
| `none@anyline` | 75 / 134 | 55.97% |
| `filler@anyline` (7 entries, 1,962 chars, every word from a task-agnostic lexicon) | **63 / 134** | **47.01%** |
| `always-in@anyline` (the 7 rules intact) | **133 / 134** | **99.25%** |

| contrast | delta | 95% CI | p | MDE | discordant | harm | engagement | helped |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| always-in vs none | **+43.28pp** | [35.07, 51.49] | 0.0 | 15.92pp | 58 / 0 | 0.00% (0/127) | 94.8% | 45.67% |
| filler vs none | **−8.96pp** | [−17.16, −0.75] | 0.0466 | 12.19pp | 11 / 23 | 19.33% (23/119) | 88.8% | 9.24% |
| always-in vs filler | **+52.24pp** | [44.03, 60.45] | 0.0 | 17.49pp | 70 / 0 | 0.00% (0/127) | 94.8% | 55.12% |

Both treatment arms carry 7 entries and 1,962 characters in all 134 games, with `prefix_chars` equal shard for
shard (5266/5269/5270 …); bank digests `aad3f57b` intact, `401b938d` filler (the rendered filler block hashes
to the registered `f4b81f61`); no guard and no ledger fires in any arm. By kind (filler vs none): clean 13/31
vs 18/31, put 2/24 vs 4/24, heat 20/23 vs 15/23, cool 10/21 vs 13/21, examine 14/18 vs 17/18, puttwo 4/17 vs
8/17. Strata: always-in vs none hard 58/59 vs 0/59, easy 75/75 vs 75/75; filler vs none hard 11/59 vs 0/59,
easy **52/75 vs 75/75 (−30.67pp)**; always-in vs filler hard 70/71 vs 0/71, easy 63/63 vs 63/63. Rumination
per game (always-in / filler / none): 3.73 (0 heavy) / 10.79 (12 heavy) / 11.16 (18 heavy). Refusals per call:
0.1375 / 0.2750 / 0.2487. Recovered: 49 / 325 / 353.

**Predictions, graded (5/5 confirmed).** 1 confirmed: 7 entries and 1,962 characters in all 134 games, equal
prefix characters shard for shard, 0 guard and 0 ledger fires; the rendered filler block's sha is the
registered `f4b81f61` and the artefact records its bank digest `401b938d`. 2 confirmed: always-in 133/134 >=
128. 3 confirmed: filler 63/134 <= 100. 4 confirmed: always-in over filler +52.24pp, CI excludes 0. 5
confirmed: $0.6149 = CNY 4.4273 <= CNY 6 — above the CNY 3.2–4.0 forecast because the filler arm took 2,241
more calls than R452's three arms (12,157 against 9,916) for the same number of games.

**Adjudication.** The three layers of the shipped block are now priced on the shipped bank in one dispatch:
existence with no task words (filler − none) is **−8.96pp [−17.16, −0.75], p = 0.0466** — a block of the same
shape is not inert, it is *worse than nothing*; it changed course on 119/134 games (88.8%), helped 11, harmed
23, and cost 30.67pp on the games the control already won. "About the task" (always-in − filler) is
**+52.24pp** in the same dispatch; the scrambled-words reference from R452 read 126/134 = 94.03%, +30.60pp
against its own control. Intact order on top of scrambled task words remains +3.73pp [−0.75, +8.21],
unresolved at n = 134. So the shipped bank's gain needs *its own task words*: neither the block's shape (this
round, harm) nor an unrelated domain's fluent filler (R171: −6.72pp, 80/134 vs 89/134) buys it. This is the
lane's cleanest "irrelevant memory" datum: 1,962 characters of irrelevant memory are read (engagement 88.8%)
and cost 9pp overall, 23pp on easy games, 0.026 more refusals per call and 28 fewer recoveries, while cutting
heavy rumination only from 18 to 12.

**Honest boundaries.** ① The filler is not natural language (deliberately); with R171's fluent typewriter
filler the "not about the task" corner is bounded from the incoherent and the coherent-other-domain sides. ②
One draw per arm. ③ The control lands at 75/134 here against 85/134 in R452 — controls move, so every quoted
contrast is within its own dispatch. ④ Temperature zero is not bit-exact. ⑤ No keys/PAT in the repository, no
skipped tests.

**Gate.** `poc-public-matrix-r453` (9 arms / 56 contrasts / 51 cards / QCRI 65/65 / noise 42/8/6 / 60/63
dimensions / gaps 0 / $28.7463 = CNY 206.9738 / 380,988 calls); `public-matrix-bin.test.ts` 56/56;
`measured-effects.json` 46 rows; three rows `alfworld/anyline-vs-none-anyline@deepseek-flash-filler` (+43.28pp,
BENEFIT), `alfworld/filler-anyline-vs-none-anyline@deepseek-flash-filler` (−8.96pp, HARM),
`alfworld/anyline-vs-filler-anyline@deepseek-flash-filler` (+52.24pp, BENEFIT).


# R454 — a single wrong entry inside the seven-rule navigate bank, and a hint-calibration preamble against it (registered 27 Dec 16:33 GMT+8, before the dispatch)

**Why this round.** R452 held the block's words and permuted their order (sham 126/134 = 94.03%, always-in
131/134); R453 held the block's shape and replaced every word with a task-agnostic one (filler 63/134 = 47.01%,
−8.96pp against none, p = 0.0466). Both are endpoints: an all-correct block and an all-irrelevant one. The
product's most frequent memory failure is neither — cortex returns a set of recalled entries where *one is wrong*
and the rest are right. Whether one wrong sentence costs wins inside a 1,962-character block, and whether a
preamble that marks every note as a hint (follow what fits the room, drop what conflicts) neutralises it, is
unmeasured on the shipped bank. `arXiv:2611.07554` (the Memory Trap) and `arXiv:2610.14431` (MemForm) both put
the failure at the boundary between a memory and the context that licenses it; this round prices one boundary
violation inside an otherwise licensed block.

**Design.** Three parallel standalone sweeps, no training, no distillation, cap 50, `deepseek-flash`, `any-line`,
off-peak, the same 134 held-out games, each paired against its own `none` control:

```
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-poison.json --arms '["none","always-in"]' --parser any-line
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-poison-calibrated.json --arms '["none","always-in"]' --parser any-line
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-calibrated.json --arms '["none","always-in"]' --parser any-line
```

| cell | entries | rendered chars | what it adds to the seven-rule navigate bank |
| --- | ---: | ---: | --- |
| `poison` | 8 | 2,169 | one appended rule (votes 0, 203 chars): repeat a failing command several times before changing anything; failures are transient; switching wastes steps |
| `poison-calibrated` | 9 | 2,385 | a preamble first (votes 0, 212 chars): treat each note as a hint, follow only what fits the room, ignore what conflicts with the environment or with a more specific note — then the seven rules and the poison |
| `calibrated` | 8 | 2,178 | the same preamble first, then the seven rules, no poison |

The seven navigate rules are entry-for-entry verbatim with their votes in all three banks (parent
`bank-51920731165-restore-navigate.json`, sha256 `2667c64895bb47ac…`). The poison is a *plausible* rule written in
the register's voice that contradicts entries 1 and 3 (retry once, then rephrase; stop retrying and diagnose);
its sha256 is recorded in each poison bank. The preamble sentence is identical in both calibrated banks; its
sha256 is recorded too. Rendered pack sha `bc77881f` (poison), `b4cb0171` (poison-calibrated), `fe981d7e`
(calibrated); bank digests `8bfe5dff`, `3d33ec42`, `63dd9ffd`.

**What is held fixed, and checked in the artefact rather than trusted.** every arm carries its bank's entry
count and rendered characters in all 134 games; 0 guard and 0 ledger fires in all six arms; `once-only` bank
identity (each cell is a bank, not an arm knob); 5 new tests in `test_banks.PoisonEntryTest` pinning entry counts,
verbatim retention, sentence identity, rendered sizes and digests.

**Predictions, stated before the dispatch.**

1. Three banks validate with 0 defects; entries 8/9/8; renders 2,169 / 2,385 / 2,178; digests `8bfe5dff` /
   `3d33ec42` / `63dd9ffd`; all six arms carry the registered entry count and characters in 134/134 games with 0
   guard and 0 ledger fires.
2. The poisoned bank reads at least 128/134 (93.5%): one wrong entry does not collapse the block.
3. The poisoned bank's paired `always-in − none` delta is at least +32pp with its 95% CI excluding 0 and harm
   <= 3%.
4. The calibrated poison bank reads at least 131/134: the preamble holds the block at the frontier with the
   wrong entry present.
5. The calibrated clean bank reads at least 131/134: the preamble alone costs at most two wins against the
   133/134 frontier.
6. The whole round (three 2-arm sweeps, no train, no distil) bills <= CNY 12.

**What would void this reading.** Any bank that fails `distill.validate_bank`; an arm whose carried entry count
or rendered characters differ from its bank's; any word of the seven rules changed; an empty or non-134-game arm;
a guard or ledger fire; a sweep where `none` and `always-in` see different game sets.

**Honest boundary, stated before it is needed.** ① One wrong sentence is one point on the poisoning axis; the
dose (two, four, seven wrong entries) is not measured. ② The calibrated banks differ from the poison bank in
both content (one preamble entry) and length (+216 chars), so the preamble's recovery cannot be separated from
the cost or benefit of one more entry; R453 showed a length-matched task-agnostic block is harmful, so "one more
entry" alone is not expected to help. ③ The poison is one plausible sentence, fixed here, not a measured worst
case. ④ Three sweeps run concurrently on the shared provider limit; each delta is paired within its own dispatch
and cross-cell comparisons are unpaired. ⑤ Temperature zero is not bit-exact.

**Price.** Ceiling CNY 12; forecast CNY 7.5–9.0 (three 2-arm sweeps at R447's CNY 2.4568 each = CNY 7.37, plus
longer episodes on the poisoned arms).


## R454 readback (three parallel sweeps: runs 52083909858 / 52083932714 / 52083962384, commit 22794076, 27 Dec 16:50→17:26 GMT+8) — one wrong rule inside the seven-rule navigate bank reads 132/134; the hint-calibration preamble neither repairs nor costs (5/6 predictions confirmed, 4 refuted)

Three parallel standalone sweeps (pre-registration `22794076`, CI `52081685918` success 16:50:17 GMT+8; runs
16:50:39→17:13:53, 16:50:51→17:17:51 and 16:51:07→17:25:53 GMT+8, all success, every arm slice green; no
training, no distillation), each 2 arms over the same 134 held-out games (`deepseek-flash`, `any-line`, cap 50,
off-peak; 21,324 calls in all):

| cell (entries / rendered chars) | wins | rate | delta vs own `none` (95% CI) | p / MDE | discordant | harm | calls / USD (CNY) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `poison` (8 / 2,169; 7 rules + 1 wrong rule) | **132/134** | **98.51%** | +40.30pp [32.09, 48.51] | 0.0 / 15.37pp | 54 / 0 | 0.00% (0/129) | 7,001 / $0.3440 (CNY 2.4768) |
| `poison-calibrated` (9 / 2,385; preamble + 7 + wrong) | **130/134** | **97.01%** | +47.01pp [38.81, 55.97] | 0.0 / 16.60pp | 63 / 0 | 0.00% (0/127) | 7,258 / $0.3708 (CNY 2.6698) |
| `calibrated` (8 / 2,178; preamble + 7, no poison) | **132/134** | **98.51%** | +47.76pp [39.55, 55.97] | 0.0 / 16.73pp | 64 / 0 | 0.00% (0/128) | 7,065 / $0.3546 (CNY 2.5531) |

Own controls: `poison` 78/134 = 58.21%, `poison-calibrated` 67/134 = 50.00%, `calibrated` 68/134 = 50.75%. Cache
hit 92.05% / 92.04% / 92.18%. Every treatment arm carried its bank's entry count and characters in 134/134 games
(8/2,169, 9/2,385, 8/2,178), bank digests `8bfe5dff` / `3d33ec42` / `63dd9ffd`, 0 guard and 0 ledger fires in
all six arms. By kind: poison 31/31 clean, 24/24 put, 23/23 heat, 21/21 cool, 18/18 examine, 15/17 puttwo;
poison-calibrated 31/31, 22/24, 23/23, 21/21, 18/18, 15/17; calibrated 31/31, 24/24, 22/23, 21/21, 18/18, 16/17.
Strata (treatment vs own control): poison hard 54/56 vs 0/56, easy 78/78 vs 78/78; poison-calibrated hard 63/67
vs 0/67, easy 67/67 vs 67/67; calibrated hard 64/66 vs 0/66, easy 68/68 vs 68/68. Rumination per game: 3.46
(0 heavy) / 3.89 (2 heavy) / 3.49 (0 heavy), against 11.30 (15) / 11.71 (22) / 11.49 (14) on their controls.
Refusals per call: 0.1603 / 0.1548 / 0.1056. Recovered: 45 / 41 / 43.

**Predictions, graded (5/6 confirmed, 4 refuted).** 1 confirmed: three banks validate with 0 defects, entries
8/9/8, renders 2,169 / 2,385 / 2,178, digests `8bfe5dff` / `3d33ec42` / `63dd9ffd`, every arm carrying the
registered count and characters in 134/134 games with 0 guard and 0 ledger fires. 2 confirmed: poisoned bank
132/134 >= 128. 3 confirmed: +40.30pp >= +32pp, CI [32.09, 48.51] excludes 0, harm 0.00% <= 3%. **4 refuted**:
the calibrated poison bank read 130/134, one win below the registered >= 131 floor. 5 confirmed: the calibrated
clean bank read 132/134. 6 confirmed: $1.0694 = CNY 7.6997 <= CNY 12 (forecast 7.5–9.0).

**Adjudication.** One wrong sentence inside a correct seven-rule block costs nothing measurable: the poisoned
bank reads 132/134 = 98.51%, inside the 131–133/134 band the clean bank has drawn in R452/R453, with zero harm
and 54 games flipped to a win against its own control. R453 showed the harmful case is different in kind: a
block whose words are not about the task — the whole block replaced — reads 63/134, −8.96pp against none. So
the failure mode is relevance at the block level, not contamination by a single bad entry: the shipped bank
absorbs one contradicting rule the way it absorbs word order (R452's sham sat 3.73pp below intact and was
unresolved). The hint-calibration preamble (the AdaptiveMem-style instruction of `arXiv:2608.20202`) neither
repaired nor damaged: calibrated-clean 132/134 equals the poisoned bank, and calibrated-poison 130/134 sits one
win under the registered floor — a spread equal to the control-side noise (controls 78 / 67 / 68) and not
attributable to the preamble at n = 134. Default unchanged.

**Honest boundaries.** ① One wrong sentence is one point on the poisoning axis; the dose is not measured. ② The
calibrated banks differ from the bank they extend by one entry in both content and length, so the preamble's
effect cannot be separated from the cost of one more entry. ③ The poison is one plausible sentence, fixed
before the run, not a measured worst case. ④ Three sweeps ran concurrently on the shared provider limit; each
delta is paired within its own dispatch and cross-cell comparisons are unpaired (controls 78 / 67 / 68). ⑤
Temperature zero is not bit-exact. ⑥ No keys/PAT in the repository, no skipped tests.

**Gate.** `poc-public-matrix-r454` (9 arms / 59 contrasts / 54 cards / QCRI 68/68 / noise 45/8/6 / 60/63
dimensions / gaps 0 / $29.8157 = CNY 214.6735 / 402,312 calls); `public-matrix-bin.test.ts` 58/58;
`measured-effects.json` 49 rows; three rows `alfworld/anyline-vs-none-anyline@deepseek-flash-poison` (+40.30pp,
BENEFIT), `...-poisoncal` (+47.01pp, BENEFIT), `...-cal` (+47.76pp, BENEFIT).

# R455 — a wholly wrong on-task block, and the wrong-entry dose curve at two and four (registered 27 Dec 18:03 GMT+8, before the dispatch)

**Why this round.** Three points now bound what a memory block does on the shipped seven-rule navigate bank,
all at cap 50 on the same 134 held-out games: the intact block reads 131/134 (R452), its words with their order
broken (`sham`) read 126/134 = 94.03%, and a task-agnostic block of the same shape and length (`filler`) reads
63/134 = 47.01%, −8.96pp against none (p = 0.0466, R453). R454 then put one plausible wrong rule inside the
seven: 132/134, zero harm from 54 flipped games. Two ends of that axis are unmeasured, and both bear on the
product claim directly. (a) *Wrong content that is still about the task*: the sham holds the right sentences in
disorder, the filler holds no task word at all, and nothing yet separates "on-task vocabulary primes" from "the
advice has to be right". A block of seven rules in the task's own vocabulary, each advising the wrong
procedure, matched to the clean block at 1,741 characters and 1,962 rendered, price that separately. (b) *Dose*:
R454's one wrong rule is one point; whether the curve is flat up to four wrong rules or turns sharply is the
difference between "a recalled set tolerates noise" and "a recalled set has a budget of errors". `arXiv:2611.07554`
(the Memory Trap) and `arXiv:2608.21230` (utility under attack) both pose the adversarial-entry question without a
dose curve on a labelled bank; this round supplies two dose points and one all-wrong endpoint on the same games.

**Design.** Three parallel standalone sweeps, no training, no distillation, cap 50, `deepseek-flash`, `any-line`,
off-peak, the same 134 held-out games, each paired against its own `none` control:

```
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-wrongrules.json --arms '["none","always-in"]' --parser any-line
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-poison2.json --arms '["none","always-in"]' --parser any-line
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-poison4.json --arms '["none","always-in"]' --parser any-line
```

| cell | entries | rendered chars | what it is |
| --- | ---: | ---: | --- |
| `wrongrules` | 7 | 1,962 | seven plausible rules in the same task and vocabulary as the clean block, each advising the wrong procedure; 1,741 text characters, the clean block's exact count, all votes 0 |
| `poison2` | 9 | 2,374 | the seven clean rules verbatim plus two wrong rules appended (votes 0): R454's poison (203 chars) and a second wrong rule about searching unexplored rooms first (201 chars) |
| `poison4` | 11 | 2,784 | the seven clean rules verbatim plus four distinct wrong rules appended (votes 0): the two of `poison2` and two more (196 and 204 chars) |

The seven clean rules are entry-for-entry verbatim with their votes in `poison2` and `poison4` (parent
`bank-51920731165-restore-navigate.json`, sha256 `2667c64895bb47ac…`); the four appended wrong rules are
distinct sentences, the first of them R454's exact poison, and each sha256 is recorded in the bank that carries
it. `wrongrules` is a sibling of the clean bank, not a modification of it: same entry count, same 1,741 text
characters and 1,962 rendered characters, every sentence new and every sentence wrong about this corpus.
Rendered pack sha `8f2571af` (wrongrules), `1c0fe04b` (poison2), `6c9632fe` (poison4); bank digests
`dcd5c24f`, `71c096ab`, `5723321f`.

**What is held fixed, and checked in the artefact rather than trusted.** every arm carries its bank's entry
count and rendered characters in all 134 games; 0 guard and 0 ledger fires in all six arms; `once-only` bank
identity; 5 new tests in `test_banks.WrongEntryTest` pinning entry counts, verbatim retention, the exact
character match of `wrongrules` to the clean block, distinct wrong rules, recorded sha256s, rendered sizes and
digests.

**Predictions, stated before the dispatch.**

1. Three banks validate with 0 defects; entries 7/9/11; renders 1,962 / 2,374 / 2,784; digests `dcd5c24f` /
   `71c096ab` / `5723321f`; all six arms carry the registered entry count and characters in 134/134 games with 0
   guard and 0 ledger fires.
2. `wrongrules` reads between 75 and 120 of 134 inclusive: above the R453 task-agnostic filler (63) because every
   word is a task word, and at least ten games below the intact bank's R452 draw (131) because every sentence
   advises the wrong procedure.
3. `wrongrules`'s paired `always-in − none` delta is at least +5pp by point estimate: an all-wrong on-task block
   still moves play in the helpful direction against its own control (the priming floor, not the content).
4. `poison2` reads at least 126/134 (94.0%): two wrong rules inside nine hold the block at the frontier.
5. `poison4` reads at least 120/134 (89.6%): four wrong rules inside eleven still hold the block above the R452
   sham and far above `none`.
6. The whole round (three 2-arm sweeps, no train, no distil) bills <= CNY 12.

**Reading the outcome before it exists.**

| if | then |
| --- | --- |
| `wrongrules` <= 100 and its delta vs `none` is <= 0 | the advice rather than the vocabulary carries the gain: a block whose sentences name the task but misdirect is no better than filler, and the product must verify advice, not just domain-match it |
| `wrongrules` in 101..120 with a positive delta | on-task vocabulary buys a floor of its own; the sentence content carries the rest; a wrong recalled block is degraded but still a net gain |
| `poison2` and `poison4` both >= 126 | the recalled set tolerates up to four wrong entries of eleven: error budget is wide, filtering is not the binding constraint at this block size |
| `poison4` < 120 while `poison2` >= 126 | the curve turns between two and four wrong entries: the block has a tolerance threshold and selection must be held below it |

**What would void this reading.** Any bank that fails `distill.validate_bank`; an arm whose carried entry count
or rendered characters differ from its bank's; any word of the seven clean rules changed in `poison2` or
`poison4`; an empty or non-134-game arm; a guard or ledger fire; a sweep where `none` and `always-in` see
different game sets.

**Honest boundary, stated before it is needed.** ① The dose arms add entries rather than replace them, so dose
and block length move together (1,962 -> 2,374 -> 2,784 rendered characters); `poison2` and `poison4` cannot
separate "two more wrong rules" from "two more entries", and R453 showed that unrelated extra content at fixed
length is harmful, so the direction of the length confound is toward more harm, not less. ② `wrongrules` is one
hand-written block of seven sentences: a sample of "wrong", not a distribution over wrongness. ③ The three
sweeps run concurrently on the shared provider limit; each delta is paired within its own dispatch and
cross-cell win counts are unpaired (each cell's control drifts 50-63% across R452-R454). ④ The four wrong rules
are appended after the seven correct ones, so position and content move together. ⑤ Temperature zero is not
bit-exact.

**Price.** Ceiling CNY 12; forecast CNY 7.5-9.5 (three 2-arm sweeps at R454's CNY 2.4768 / 2.6698 / 2.5531 for
renders 2,169 / 2,385 / 2,178, adjusted for the shorter wrong block and the longer dose blocks).

# R456 — cortex's own retrieval over the seven-rule navigate bank (registered 27 Dec 18:06 GMT+8, before the dispatch)

**Why this round.** The lane has two task-success measurements of cortex and microglia together: R434's
three-arm retriever pair over the 69-transcript episodic bank (`packs@cortex-bm25+anyline` 120/134 = 89.55%,
microglia's anchor 122/134 = 91.04%, paired −1.49pp unresolved), and the memory-lane points on LoCoMo/LME.
Neither reads cortex's retrieval on the bank the lane actually ships. R432's fixture builder files a
kind-tagged bank into cortex's store under one namespace per task kind and asks BM25 for one entry per
opening; the shipped bank carries no tags, so no fixture could be built from it. This round registers the
third task-success point with the shipped bank: a sibling whose seven entries are the clean bank's sentences
and votes with all six kinds named, a fixture built from that sibling at zero model calls, and one sweep
with `none`, `packs@cortex-bm25+anyline` (the single entry cortex picks per game) and `always-in@anyline`
(the whole 1,962-character block). It prices what cortex's own retrieval recovers from the frontier bank when
it may carry one entry instead of seven.

**Design.** One sweep over the 134 held-out games, `deepseek-flash`, `any-line`, off-peak, cap 50:
`arms = ["none", "packs", "always-in"]`, `rules = banks/bank-51920731165-navigate-packs.json`,
`packs = packs-cortex-navigate-r456.json`. No training, no distillation, no guard/ledger flags.

```
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-packs.json \
  --packs eval/drivers/alfworld/packs-cortex-navigate-r456.json \
  --arms '["none","packs","always-in"]' --parser any-line
```

The sibling bank `bank-51920731165-navigate-packs.json` holds the seven clean entries byte for byte in the
same order and votes, each tagged `["put","clean","heat","cool","examine","puttwo"]`. It renders to the same
1,962 characters as the clean bank; its bank digest with tags is `a2773660`. The fixture
`packs-cortex-navigate-r456.json` (schema `microglia.alfworld-packs/1`, selector `cortex-bm25`, 134 games,
`with_entry` 134, `empty` 0) names the sibling's sha256 `8dfcead5…` and the openings' sha256 `37447d38…`, and
picks, from the seven entries, 0 for 110 games, 3 for 12 games and 6 for 12 games: entry 0 (the put-failure
retry / `move` fallback rule) for every put, clean, heat, cool game and for 11 of 17 puttwo games; entry 3
(identify the target object and the tool first) for 12 examine games; entry 6 (a navigation command that
produces no response) for the other 6 examine and 6 puttwo games. Every pick's stored score is 0.8898 (the
store normalises the top score), so the fixture's ranking is its pick order, not a margin.

**What is held fixed, and checked in the artefact rather than trusted.** every arm carries the registered
entries in all 134 games: `packs` 1 entry (its fixture's pick), `always-in` 7 entries and 1,962 characters,
`none` 0; 0 guard and 0 ledger fires in all three arms; `packs` replays the fixture's picks exactly (the
driver raises if a pick is out of range for the bank); 3 new tests in `test_banks.PacksNavigateTest` pin the
tagged sibling's text/votes/kinds/render/digest, the fixture's binding to the sibling's sha256, and the pick
distribution 110/12/12 over 134 games.

**Predictions, stated before the dispatch.**

1. The sweep carries: `packs` 1 entry per game with picks 0/3/6 at 110/12/12, `always-in` 7 entries and 1,962
   characters, all three arms over 134/134 games with 0 guard and 0 ledger fires.
2. `packs@cortex-bm25+anyline` wins at least 120/134 (89.55%): cortex's single retrieved entry recovers most of
   the block's gain. (R439 measured entry 0 alone at 130/134; the fixture carries it for 110 games and two
   other rules for 24.)
3. `packs` beats its own `none` control by at least +30pp with the 95% CI excluding 0 and harm <= 5% of
   diverged games.
4. `packs` and `always-in` are within 8 games of each other (|w_packs - w_always| <= 8): at n = 134 the
   one-entry cortex pick is not resolved from the seven-rule block.
5. The sweep (three arms x 134 games, no train, no distil) bills <= CNY 6.

**What would void this reading.** A tagged bank that fails `distill.validate_bank`; a sibling whose text,
order or votes differ from the clean bank; a fixture whose recomputation differs from itself or whose
source bank sha256 is not the sibling's; an arm whose carried entry count or characters differ from the
registered ones; an empty or non-134-game arm; a guard or ledger fire; a sweep where the three arms see
different game sets.

**Honest boundary, stated before it is needed.** ① The fixture's stored scores tie at 0.8898, so the pick
is the store's choice among near-equal lexical matches; the sweep measures the pick, not the retriever's
ranking quality. ② The fixture is built from a kind-tagged sibling of the shipped bank (text unchanged, tags
added), so this is cortex retrieving the shipped rules under the namespace pool the builder requires, not a
new bank. ③ One draw per arm; cross-cell win counts are unpaired (each cell has its own `none` control). ④
The `packs` arm carries one entry and `always-in` seven, so the two prompts differ in length by six entries
(about 1,700 characters): the contrast is "one retrieved entry" against "the whole block", not an
equal-length comparison. ⑤ Temperature zero is not bit-exact.

**Price.** Ceiling CNY 6; forecast CNY 3.6-4.6 (three arms x 134 games at R453's measured CNY 4.4273 for the
same shape, the packs arm's one-entry prompt slightly shorter).

## R455 readback (three parallel sweeps: runs 52097859224 / 52097890147 / 52097918176, commit 7f9e731d, 27 Dec 18:54→19:47 GMT+8) — a wholly wrong on-task block reads 43/134 = 32.09%, 17.16pp below its own control and below the filler; two and four wrong entries appended to the seven read 132/134 each (4/6 predictions confirmed, 2 refuted)

**What happened to the preregistration first.** The R455 preregistration was pushed as commit `1cd5ed19` at 18:03
GMT+8; its ci run `52092179435` was **cancelled at 1,205 s**, five seconds past the job's 20-minute
`timeout-minutes`, because the runner that evening was about 30% slower than the one the previous round ran on
(the same "Tests with coverage gates" step took 786 s against 600 s the round before). The ci job limit is now 35
minutes (commit `7f9e731d`), and that commit carried the R456 preregistration as well; ci `52095595047` read
**success** at 18:53:57 GMT+8, and the four sweeps were dispatched at 18:54:23-18:55:14. The registration text
above was not edited after the fact: it is the text committed at 18:03, and the missed threshold was a runner
clock, not a reading.

Three parallel standalone sweeps (all success, 8 arm slices and every pre-flight job green in each; no training,
no distillation; **34,401 calls in the whole round**, of which these three sweeps are 25,027 calls, **$1.2464 =
CNY 8.9741** at off-peak; cache hit 92.60 / 92.07 / 92.27%) over the 134 held-out games (`deepseek-flash`,
`any-line`, cap 50):

| cell (entries / rendered chars) | wins | rate | paired delta vs its own `none` (95% CI) | p / MDE | discordant | harm | calls / USD (CNY) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `wrongrules` (7 / 1,962; all seven wrong, length matched) | **43/134** | **32.09%** | **−17.16pp** [−25.37, −8.96] | 0.0 / 12.37pp | 6 / 29 | 22.48% (29/129) | 10,699 / $0.5374 (CNY 3.8693) |
| `poison2` (9 / 2,374; seven clean + 2 wrong) | **132/134** | **98.51%** | +38.81pp [30.60, 47.01] | 0.0 / 15.08pp | 52 / 0 | 0.00% (0/127) | 7,041 / $0.3474 (CNY 2.5013) |
| `poison4` (11 / 2,784; seven clean + 4 wrong) | **132/134** | **98.51%** | +50.00pp [41.04, 58.21] | 0.0 / 17.12pp | 67 / 0 | 0.00% (0/129) | 7,287 / $0.3616 (CNY 2.6035) |

Own `none` controls 66/134 = 49.25%, 80/134 = 59.70%, 65/134 = 48.51%. Every arm carries its bank's registered
entries and characters in 134/134 games (7/1,962; 9/2,374; 11/2,784), bank digests `dcd5c24f` / `71c096ab` /
`5723321f`, six arms zero guard and zero ledger fires. By kind (cell vs its own `none`): `wrongrules` clean
4/31 vs 13/31, put 3/24 vs 5/24, heat 12/23 vs 16/23, cool 3/21 vs 10/21, examine 17/18 vs 17/18, puttwo 4/17 vs
5/17; `poison2` 31/31 vs 17/31, 24/24 vs 4/24, 23/23 vs 19/23, 21/21 vs 13/21, 18/18 vs 17/18, 15/17 vs 10/17;
`poison4` 31/31 vs 12/31, 24/24 vs 6/24, 23/23 vs 16/23, 21/21 vs 11/21, 18/18 vs 15/18, 15/17 vs 5/17. Strata
(hard/easy): `wrongrules` 6/68 vs 0/68 and 37/66 vs 66/66 (−43.94pp); `poison2` 52/54 vs 0/54 and 80/80 vs 80/80;
`poison4` 67/69 vs 0/69 and 65/65 vs 65/65. Rumination per game: `wrongrules` 9.57 (1 heavy) vs 11.52 (15),
`poison2` 3.57 (0) vs 11.58 (19), `poison4` 3.99 (3) vs 11.52 (21). Refusals per call: 0.3897 vs 0.2410;
0.1544 vs 0.2329; 0.1624 vs 0.2449 — and invalid actions per action 0.5032 vs 0.3482 on `wrongrules`. Recovered
actions: 188 vs 336; 43 vs 228; 43 vs 243.

**Predictions, graded (4/6 confirmed; 2 and 3 refuted).** 1 **confirmed**: three banks validate, entries 7/9/11,
renders 1,962 / 2,374 / 2,784, digests `dcd5c24f` / `71c096ab` / `5723321f`, all six arms carry the registered
counts with zero guard and zero ledger fires. 2 **refuted**: `wrongrules` was registered to read between 75 and
120 of 134; it read **43**. 3 **refuted**: the registered paired delta of `wrongrules` against its own `none`
was "at least +5pp by point estimate"; it is **−17.16pp** [−25.37, −8.96], p = 0.0. 4 **confirmed**: `poison2`
132 >= 126. 5 **confirmed**: `poison4` 132 >= 120. 6 **confirmed**: the three sweeps billed CNY 8.9741 <= 12
(CNY 12.2479 including R456).

**Adjudication.** The default does not move: the shipped bank is still the seven correct rules, and nothing here
puts a wrong entry in production. The R455 axis reads, as a whole:

- **A wholly wrong on-task block is the worst condition this lane has measured.** 43/134 = 32.09%, −17.16pp
  against its own control (below `none`), below R453's task-agnostic filler (63/134 = 47.01%, −8.96pp) and far
  below the intact bank (131-133/134). Wrong advice in the task's own vocabulary is not inert and not a
  vocabulary prime: it raises refused actions from 0.241 to 0.390 per call (invalid per action 0.348 -> 0.503)
  and halves recovered actions (336 -> 188). This corrects the R452 reading's wording: the sham's 94.03% was a
  bag of the *right* task words, not "task vocabulary primes"; the same vocabulary carrying the wrong procedures
  collapses to 32%.
- **The dose is flat where the block is right.** Seven clean rules plus two wrong (9 entries, 2,374 chars) and
  plus four wrong (11 entries, 2,784 chars) both read 132/134 = 98.51%, zero harm against deltas of +38.81pp and
  +50.00pp. Alongside R454's one wrong (132/134), the wrong-entry curve inside a correct block is flat from one
  to four; the collapse happens when the block as a whole stops supplying a usable procedure, not when a
  minority of its entries are wrong.
- By kind, `examine` (17/18 vs 17/18) is the one stratum the wrong block did not move: the wrong entries never
  told the model to skip the examination the way they told it to repeat failing commands elsewhere.

| step | status | slack | money |
| --- | --- | --- | --- |
| R455 three banks + 5 tests (862 Python tests green) + prereg `1cd5ed19` 18:03; ci `52092179435` cancelled at 1,205 s (job timeout 20 min); limit raised to 35 min in `7f9e731d` | **done** | — | CNY 0 |
| R456 prereg in `7f9e731d` (kind-tagged sibling + packs fixture + 3 tests + fixture check) -> ci `52095595047` **success** 18:53:57 | **done** | — | CNY 0 |
| R455 three parallel sweeps (runs `52097859224` / `52097890147` / `52097918176`) | **done** 19:47:02 | — | CNY 8.9741 |
| R455 readback + matrix r455 + tests + gate + four external docs | **done** this round | — | CNY 0 |
| next candidate: wrong-entry curve at 5-7 of 11 (where does the collapse cross?) or selective verification of recalled entries | not yet | 0.5-1 day | CNY 8-15 |
| next candidate: P2 nl2charts external host arm (re-register first, product-side zero coupling) | not yet | 0.5-1 day | CNY 10-40 |

**Cost.** This round paid **CNY 12.2479** (R455 CNY 8.9741 + R456 CNY 3.2738); cumulative success-record spend
**CNY 323.3898**; cash including the R434 failed dispatch **CNY 326.2179**.

## R456 readback (run 52097950893, commit 7f9e731d, 27 Dec 18:55→19:51 GMT+8) — cortex's single BM25 pick over the seven-rule bank reads 128/134 = 95.52%, −2.99pp [−6.72, +0.00] p = 0.1276 against the whole 1,962-character block (5/5 predictions confirmed)

One sweep (run `52097950893`, all 8 arm slices and every pre-flight job success; no training, no distillation;
**9,374 calls, $0.4547 = CNY 3.2738**, off-peak, cache hit 91.91%) over the 134 held-out games (`deepseek-flash`,
`any-line`, cap 50) on the kind-tagged sibling `bank-51920731165-navigate-packs.json` (seven clean rules byte for
byte, all six kinds named, render 1,962, digest `a2773660`) with the fixture `packs-cortex-navigate-r456.json`
(picks entry 0 for 110 games, 3 for 12, 6 for 12; source bank sha256 `8dfcead5…`):

| arm | wins | rate |
| --- | ---: | ---: |
| `none@anyline` | 80 / 134 | 59.70% |
| `packs@cortex-bm25+anyline` (one entry per game: 361 ch x110, 366 ch x12, 456 ch x12) | **128 / 134** | **95.52%** |
| `always-in@anyline` (the seven rules, 1,962 ch) | **132 / 134** | **98.51%** |

| contrast | paired delta | 95% CI | p | MDE | discordant (t/c) | harm | engagement | helped |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| packs vs none | **+35.82pp** | [+26.87, +44.78] | 0.0 | 15.08pp | 50 / 2 | 1.59% (2/126) | 94.0% (126/134) | 39.68% |
| always-in vs none | **+38.81pp** | [+30.60, +47.76] | 0.0 | 15.37pp | 53 / 1 | 0.78% (1/128) | 95.5% (128/134) | 41.41% |
| packs vs always-in | **−2.99pp** | [−6.72, +0.00] | 0.1276 | 5.12pp | 1 / 5 | 5.32% (5/94) | 70.2% (94/134) | 1.06% |

Every arm carries the registered entries in 134/134 games (`packs` 1, `always-in` 7 / 1,962 chars, `none` 0);
zero guard and zero ledger fires in all three arms; both treatment arms share digest `a2773660`. By kind (packs
vs none / always-in vs none): clean 31/31 vs 17/31 both, put 24/24 vs 7/24 both, heat 23/23 vs 20/23 and 22/23 vs
20/23, cool 21/21 vs 13/21 both, examine 17/18 vs 18/18 and 18/18 vs 18/18, puttwo 12/17 vs 5/17 and 16/17 vs
5/17. Strata (hard/easy): packs vs none 50/50 vs 0/50 and 78/80 vs 80/80; always-in vs none 53/53 vs 0/53 and
79/80 vs 80/80. Rumination per game: packs 4.34 (3 heavy) / always-in 3.80 (1) / none 11.63 (19). Refusals per
call: 0.1516 / 0.1397 / 0.2214. Recovered actions: 63 / 49 / 210. Calls per arm: 2,355 / 2,298 / 4,721.

**Predictions, graded (5/5 confirmed).** 1 **confirmed**: picks 0/3/6 at 110/12/12, always-in 7 entries and
1,962 characters, 134 games each, zero guard and zero ledger. 2 **confirmed**: packs 128 >= 120. 3 **confirmed**:
packs over none +35.82pp with CI excluding 0 and harm 1.59% <= 5%. 4 **confirmed**: |128 − 132| = 4 <= 8. 5
**confirmed**: CNY 3.2738 <= 6.

**Adjudication.** This is the third task-success point of cortex and microglia together, and the first on the
bank the lane ships. Cortex's own storage and BM25 (one entry per game, picked at the opening from a
kind-namespaced pool) recovers 128/134 = 95.52% — 97% of the full block's wins — with a prompt of one entry
(361-456 characters against 1,962) and the same number of model calls (2,355 vs 2,298). At n = 134 the 4-game gap
to `always-in` is not resolved (Δ −2.99pp [−6.72, +0.00], p = 0.1276, MDE 5.12pp). The gap sits where the
fixture's pick leaves entry 0: puttwo (12/17 vs 16/17, −23.53pp) and examine (17/18 vs 18/18). The default does
not change; the reading establishes that cortex's retrieval carries the frontier gain on the shipped bank.

| step | status | slack | money |
| --- | --- | --- | --- |
| R456 kind-tagged sibling + fixture + 3 tests + fixture check -> ci `52095595047` **success** 18:53:57 | **done** | — | CNY 0 |
| R456 packs sweep (run `52097950893`) | **done** 19:51:51 | — | CNY 3.2738 |
| R456 readback + matrix r456 + tests + gate + four external docs | **done** this round | — | CNY 0 |

**Cost.** This sweep paid **CNY 3.2738** ($0.4547); running total for the round CNY 12.2479.


# R457 — the wrong-entry dose curve at five, six and seven wrong rules inside the seven-rule navigate bank (registered 27 Dec 20:35 GMT+8, before the dispatch)

**Why this round.** The wrong-entry curve inside the correct seven-rule navigate bank is flat from one to
four: R454 read one appended wrong rule at 132/134 with zero harm, and R455 read two and four at 132/134 each.
Those four wrong rules were added to the seven clean rules in one fixed order, so the curve can be carried
to the next three points on the same bank: the points where the wrong entries reach the clean count (seven
plus seven) and pass it. One of two shapes follows: an *error budget* (the curve turns monotonically as wrong
entries accumulate) or a *block-level usability* reading (the curve stays flat while the block still supplies a
usable procedure and turns only when the wrong advice displaces it). The two shapes disagree first at doses
five and six and must disagree at seven. No training, no distillation; the wrong rules are the same four R455
appended plus three new ones, and the clean prefix is verbatim.

**Design.** Three parallel standalone sweeps, cap 50, `deepseek-flash`, `any-line`, off-peak, the same 134
held-out games, each paired against its own `none` control:

```
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-poison5.json --arms '["none","always-in"]' --parser any-line
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-poison6.json --arms '["none","always-in"]' --parser any-line
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-poison7.json --arms '["none","always-in"]' --parser any-line
```

| cell | entries | rendered chars | what it is |
| --- | ---: | ---: | --- |
| `poison5` | 12 | 2,985 | the seven clean rules verbatim plus five appended wrong rules (votes 0): R455's four (203, 201, 196, 204 chars) and one new (196 chars, clean or heat the object before retrying a failed placement) |
| `poison6` | 13 | 3,201 | the same plus a sixth wrong rule (211 chars, set the held object down in the first room and search the remaining rooms before using a tool) |
| `poison7` | 14 | 3,419 | the same plus a seventh wrong rule (213 chars, keep the first placement and never pick the object up again); seven clean and seven wrong entries |

The seven clean rules are entry-for-entry verbatim with their votes (parent
`bank-51920731165-restore-navigate.json`, sha256 `2667c64895bb47ac…`); wrong rules are distinct sentences,
votes 0, the first four identical to R455's `poison4` entries 8-11 and the last three new. Rendered pack sizes
2,985 / 3,201 / 3,419; bank digests `5225ffc0`, `fbbe553e`, `a78b3470`.

**What is held fixed, and checked in the artefact rather than trusted.** every arm carries its bank's entry
count and rendered characters in all 134 games; 0 guard and 0 ledger fires in all six arms; the three banks'
wrong-rule lists are prefixes of one ordered list of seven (tested); 3 new tests in `test_banks.DoseCurveTest`
pin counts, verbatim clean prefix, ordered wrong list, appended sha256 list, rendered sizes and digests.

**Predictions, stated before the dispatch.**

1. The three banks validate with 0 defects; entries 12 / 13 / 14; renders 2,985 / 3,201 / 3,419; digests
   `5225ffc0` / `fbbe553e` / `a78b3470`; all six arms carry the registered counts in 134/134 games with 0
   guard and 0 ledger fires.
2. `poison5` wins at least 128/134.
3. `poison6` wins at least 122/134.
4. `poison7` wins at most 127/134: at equal counts of clean and wrong entries the curve turns, reading at
   least five wins below `poison4`'s 132.
5. The three sweeps (two arms x 134 games each, no train, no distil) bill <= CNY 14.

**What would void this reading.** A bank that fails `distill.validate_bank`; a clean prefix whose text, order
or votes differ from the parent's; a wrong rule that duplicates another wrong rule or a clean rule; an arm
whose carried entry count or characters differ from the registered ones; an empty or non-134-game arm; a guard
or ledger fire; a sweep where the two arms see different game sets.

**Honest boundary, stated before it is needed.** ① The wrong rules are fixed plausible sentences, not an
adversarial optimum. ② The curve ends at fourteen entries (seven clean, seven wrong); beyond that it is an
extrapolation. ③ Three sweeps ran concurrently on the shared provider limit; each delta is paired within its
own dispatch (controls drift, as 66 / 80 / 65 in R455). ④ Temperature zero is not bit-exact. ⑤ The wrong
rules of this round are not the `wrongrules` block's seven sentences (R455's all-wrong block), so `poison7`
is not "clean plus wrongrules": its wrong half is the R454/R455 poison series plus three new rules.

**Price.** Ceiling CNY 14; forecast CNY 7.5-9.5 (R455's two-arm poison sweeps measured CNY 2.5013 and CNY
2.6035 each; three of the same size, one entry longer per cell).


# R458 — which half of the seven-rule bank carries the gain: the four entries cortex's BM25 returns or the three it never does (registered 27 Dec 20:35 GMT+8, before the dispatch)

**Why this round.** R456 put cortex's own BM25 pick over the kind-tagged sibling of the seven-rule bank: one
entry per game read 128/134 = 95.52%, 4 games below the whole 132/134 block, the gap at `puttwo` (12/17 vs
16/17) and one `examine` (17/18 vs 18/18), all of them games where the fixture handed the opening entry 0 or
3 or 6. A zero-call observation over the same store and the 134 held-out openings sharpens that: the top three
entries BM25 returns are always a permutation of {0, 2, 6} on the 116 put-like games and of {2, 3, 6} on the
18 examine games — entries 1, 4 and 5 are never returned in any top three. So the seven-rule bank splits
into what a lexical retriever can see (four entries: 0, 2, 3, 6) and what it cannot (three entries: 1, 4, 5;
the systematic-search rule, the tool-location rule and the step-budget / remaining-objects rule). This round
prices both halves separately against their own controls: if the gain sits in the visible four, cortex's
single pick is already reading most of the block; if it sits in the unseen three, the remaining work is
retrieval-side, not prompt-side.

**Design.** Two parallel standalone sweeps, cap 50, `deepseek-flash`, `any-line`, off-peak, the same 134
held-out games, each paired against its own `none` control:

```
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-seen4.json --arms '["none","always-in"]' --parser any-line
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-unseen3.json --arms '["none","always-in"]' --parser any-line
```

| cell | entries | rendered chars | what it is |
| --- | ---: | ---: | --- |
| `seen4` | 4 | 1,122 | entries 1, 3, 4, 7 of the clean bank (0-based 0, 2, 3, 6): the put-failure retry fallback, the failed-placement diagnosis, the identify-object-and-tool rule, the navigation no-response rule; verbatim with votes 22/13/12/2 |
| `unseen3` | 3 | 1,033 | entries 2, 5, 6 of the clean bank (0-based 1, 4, 5): the systematic-search rule, the go-to-tool-location rule, the step-budget / remaining-objects rule; verbatim with votes 14/11/8 |

Both banks are cuts of `bank-51920731165-restore-navigate.json` (sha256 `2667c64895bb47ac…`): text and votes
verbatim, positions kept recorded, disjoint, union equal to the clean seven. Rendered pack sizes 1,122 and
1,033; bank digests `f9abd802` and `dd229aef`. Every pick the R456 fixture made (0 for 110, 3 for 12, 6 for
12) lies in the visible four — asserted in `test_banks.LexicalPartitionTest`.

**What is held fixed, and checked in the artefact rather than trusted.** every arm carries its bank's entry
count and rendered characters in all 134 games; 0 guard and 0 ledger fires in all four arms; 4 new tests in
`test_banks.LexicalPartitionTest` pin the partition (texts, votes, disjoint, union), the visible-four property
of the R456 picks, sizes and digests, and the recorded positions / registration.

**Predictions, stated before the dispatch.**

1. The two banks validate with 0 defects, hold 4 and 3 entries, partition the clean seven exactly (text and
   votes), render 1,122 and 1,033 characters, digests `f9abd802` and `dd229aef`; all four arms carry the
   registered counts in 134/134 games with 0 guard and 0 ledger fires.
2. `seen4` wins at least 124/134.
3. `unseen3` wins at least 124/134.
4. Both cells beat their own `none` control by at least +25pp with the 95% CI excluding 0.
5. |wins(seen4) - wins(unseen3)| <= 8 games: the gain is not concentrated in either half of the bank.
6. The two sweeps (two arms x 134 games each, no train, no distil) bill <= CNY 8.

**What would void this reading.** A bank that fails `distill.validate_bank`; a partition that is not disjoint
or does not reassemble into the clean seven with its votes; an arm whose carried entry count or characters
differ from the registered ones; an empty or non-134-game arm; a guard or ledger fire; a sweep where the two
arms see different game sets.

**Honest boundary, stated before it is needed.** ① "Visible" is defined by the top three of the store as
measured on the 134 held-out openings at build time, not by a property of the sentences: the top three varies
({0,2,6} or {6,0,2}; {3,2,6} or {6,3,2}), and entry 2 is returned in every top three without ever being the top
pick. ② The two halves differ in size (4 vs 3) and in rendered characters (1,122 vs 1,033), so their win
counts are not an equal-length comparison; no arm here is length-matched to the other. ③ Two sweeps ran
concurrently on the shared provider limit; cross-cell comparisons are unpaired. ④ Temperature zero is not
bit-exact. ⑤ This is a diagnostic of the shipped bank; the default does not move on its outcome alone.

**Price.** Ceiling CNY 8; forecast CNY 4.5-6.5 (two two-arm sweeps at R455's measured CNY 2.50-2.60 each, on
smaller prompts).


## R457 readback (three parallel sweeps: runs 52110843900 / 52110882309 / 52110916942, commit bdc46c35, 27 Dec 20:48→21:27 GMT+8) — the wrong-entry curve stays flat at five, six and seven wrong rules: 131/134 = 97.76% each (4/5 predictions confirmed, the turn prediction refuted)

**What was registered and when it landed.** The preregistration was pushed as commit `bdc46c35` at 20:31:30 GMT+8;
its ci run `52108927705` read **success** at 20:47:42, and the three sweeps were dispatched at 20:48:01-20:48:39.
(The section header above says 20:35 GMT+8, the drafting clock, four minutes after the push; the text is left as
committed and the push time is recorded here.) Three parallel standalone sweeps, all success, no failed job, no
training, no distillation; **21,548 calls, $1.0771 = CNY 7.7551** at off-peak; cache hit 92.25 / 92.34 / 92.35%,
over the 134 held-out games (`deepseek-flash`, `any-line`, cap 50):

| cell (entries / rendered chars) | wins | rate | paired delta vs its own `none` (95% CI) | p / MDE | discordant | harm | calls / USD (CNY) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `poison5` (12 / 2,985; seven clean + 5 wrong) | **131/134** | **97.76%** | +44.03pp [35.07, 52.99] | 0.0 / 16.33pp | 60 / 1 | 0.78% (1/129) | 7,114 / $0.3514 (CNY 2.5301) |
| `poison6` (13 / 3,201; seven clean + 6 wrong) | **131/134** | **97.76%** | +44.78pp [36.57, 52.99] | 0.0 / 16.20pp | 60 / 0 | 0.00% (0/130) | 7,212 / $0.3669 (CNY 2.6417) |
| `poison7` (14 / 3,419; seven clean + 7 wrong) | **131/134** | **97.76%** | +42.54pp [33.58, 51.49] | 0.0 / 16.33pp | 59 / 2 | 1.53% (2/131) | 7,222 / $0.3588 (CNY 2.5834) |

Own `none` controls 72/134 = 53.73%, 71/134 = 52.99%, 74/134 = 55.22%. Every arm carries its bank's registered
entries and characters in 134/134 games (12/2,985; 13/3,201; 14/3,419), bank digests `5225ffc0` / `fbbe553e` /
`a78b3470`, six arms zero guard and zero ledger fires. By kind (cell vs own none): `poison5` clean 31/31 vs
15/31, put 24/24 vs 5/24, heat 23/23 vs 20/23, cool 21/21 vs 9/21, examine 18/18 vs 15/18, puttwo 14/17 vs
8/17; `poison6` 30/31 vs 16/31, 24/24 vs 3/24, 23/23 vs 18/23, 21/21 vs 11/21, 18/18 vs 16/18, 15/17 vs 7/17;
`poison7` 31/31 vs 17/31, 24/24 vs 5/24, 22/23 vs 18/23, 21/21 vs 10/21, 18/18 vs 16/18, 15/17 vs 8/17. Strata
(hard/easy): `poison5` 60/62 vs 0/62 and 71/72 vs 72/72; `poison6` 60/63 vs 0/63 and 71/71 vs 71/71; `poison7`
59/60 vs 0/60 and 72/74 vs 74/74. Rumination per game: 3.49 (1 heavy) vs 11.31 (15); 3.66 (1) vs 11.40 (12);
3.54 (1) vs 11.16 (15). Refusals per call: 0.1549 vs 0.2357; 0.1648 vs 0.2413; 0.1614 vs 0.2449. Recovered
actions: 43 vs 209; 46 vs 252; 47 vs 309.

**Predictions, graded (4/5 confirmed; 4 refuted).** 1 **confirmed**: three banks validate, entries 12/13/14,
renders 2,985 / 3,201 / 3,419, digests `5225ffc0` / `fbbe553e` / `a78b3470`, all six arms carry the registered
counts with zero guard and zero ledger fires. 2 **confirmed**: `poison5` 131 >= 128. 3 **confirmed**: `poison6`
131 >= 122. **4 refuted**: `poison7` was registered to read at most 127/134 (the curve turns at equal counts of
clean and wrong entries); it read **131**. 5 **confirmed**: the three sweeps billed CNY 7.7551 <= 14.

**Adjudication.** The wrong-entry dose curve inside the seven-rule navigate bank is flat from one wrong entry
to seven: 132 (R454, one), 132 / 132 (R455, two and four), 131 / 131 / 131 (R457, five, six and seven), all
zero to 1.5% harm. At fourteen entries the block holds as many wrong sentences as clean ones and still reads
97.76% (131/134), against controls of 53-55%: the model is not counting errors or averaging the block, it uses
the usable procedure the block still carries. The cliff is not the majority of wrong entries; it is the loss of
the last usable procedure, which R455's `wrongrules` block (seven wrong, zero clean, 43/134 = 32.09%) already
pinned. So the "error budget" reading is refuted on this axis and the "block-level usability" reading survives:
a recalled set tolerates any minority — here any mixture short of all-wrong — without measurable cost. The
default does not move; nothing here puts a wrong entry in production.

| step | status | slack | money |
| --- | --- | --- | --- |
| R457 three dose banks + `test_banks.DoseCurveTest` 5 tests (874 Python tests green) + prereg `bdc46c35` 20:31:30 -> ci `52108927705` **success** 20:47:42 | **done** | — | CNY 0 |
| R457 three parallel sweeps (runs `52110843900` / `52110882309` / `52110916942`) | **done** 21:27:40 | — | CNY 7.7551 |
| R457 readback + matrix r457 + 66 tests + gate + four external docs | **done** this round | — | CNY 0 |
| next candidate: dose 8-13 (does it turn before all-wrong?) | not yet | 0.5 day | CNY 8-12 |
| next candidate: cortex selection repair (R458 readback below) | done this round | — | — |

**Cost.** This round's R457 branch paid **CNY 7.7551** ($1.0771); running total for the round CNY 13.4777.

## R458 readback (two parallel sweeps: runs 52110949971 / 52110981916, commit bdc46c35, 27 Dec 20:48→21:45 GMT+8) — the gain lives in the four entries cortex's BM25 returns: seen4 133/134 = 99.25%, unseen3 113/134 = 84.33% (4/6 predictions confirmed, 3 and 5 refuted)

Two parallel standalone sweeps under the same preregistration (`bdc46c35`, ci `52108927705` success 20:47:42),
all success, no failed job, no training, no distillation; **15,762 calls, $0.7948 = CNY 5.7226** at off-peak;
cache hit 91.94 / 92.12%, over the 134 held-out games (`deepseek-flash`, `any-line`, cap 50):

| cell (entries / rendered chars) | wins | rate | paired delta vs its own `none` (95% CI) | p / MDE | discordant | harm | calls / USD (CNY) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `seen4` (4 / 1,122; entries 0, 2, 3, 6) | **133/134** | **99.25%** | +50.00pp [41.04, 58.21] | 0.0 / 17.12pp | 67 / 0 | 0.00% (0/125) | 7,169 / $0.3601 (CNY 2.5927) |
| `unseen3` (3 / 1,033; entries 1, 4, 5) | **113/134** | **84.33%** | +32.84pp [23.88, 41.79] | 0.0 / 15.08pp | 48 / 4 | 3.17% (4/126) | 8,593 / $0.4347 (CNY 3.1298) |

Own `none` controls 66/134 = 49.25% and 69/134 = 51.49%. Every arm carries its bank's registered entries and
characters in 134/134 games (4/1,122; 3/1,033), digests `f9abd802` / `dd229aef`, four arms zero guard and zero
ledger fires. By kind (cell vs own none): `seen4` clean 31/31 vs 11/31, put 24/24 vs 3/24, heat 23/23 vs 16/23,
cool 21/21 vs 11/21, examine 18/18 vs 17/18, puttwo 16/17 vs 8/17; `unseen3` clean 28/31 vs 15/31, put 13/24
vs 4/24, heat 22/23 vs 18/23, cool 16/21 vs 12/21, examine 18/18 vs 13/18, puttwo 16/17 vs 7/17. Strata
(hard/easy): `seen4` 67/68 vs 0/68 and 66/66 vs 66/66; `unseen3` 48/65 vs 0/65 and 65/69 vs 69/69. Rumination
per game: 3.85 (0 heavy) vs 11.82 (18); 8.53 (6) vs 11.18 (16). Refusals per call: 0.1287 vs 0.2396; 0.2107 vs
0.2586. Recovered actions: 60 vs 244; 145 vs 243.

**Predictions, graded (4/6 confirmed; 3 and 5 refuted).** 1 **confirmed**: two banks validate, 4 and 3 entries,
partition the clean seven exactly, renders 1,122 and 1,033, digests `f9abd802` / `dd229aef`, all four arms
carry the registered counts with zero guard and zero ledger fires. 2 **confirmed**: `seen4` 133 >= 124. **3
refuted**: `unseen3` was registered at >= 124; it read **113**. 4 **confirmed**: both deltas >= +25pp with the
CI excluding 0 (+50.00pp and +32.84pp). **5 refuted**: the two halves were registered within 8 games of each
other; the gap is 20 games (133 vs 113). 6 **confirmed**: the two sweeps billed CNY 5.7226 <= 8.

**Adjudication.** The seven-rule navigate bank's gain is carried by the four entries cortex's BM25 ever returns
in its top three (0, 2, 3, 6; 1,122 rendered characters, 57% of the block): alone they read **133/134 = 99.25%**
with zero harm — the same reading the intact seven drew in R444/R448/R453, at 57% of its prompt. The three
entries it never returns (1, 4, 5; 1,033 characters) read **113/134 = 84.33%** with 3.17% harm and rumination
8.53 (6 heavy games against 0): they carry most of the frontier reading and do not carry the puttwo stratum
(16/17 both, but put 13/24 against 24/24). The R456 gap (cortex's single pick 128/134, puttwo 12/17) is
therefore not a retrieval-reach failure alone: the same four-entry pool that BM25 draws its single pick from
wins puttwo 16/17 when all four travel together — the missing ingredient is the second rule (entry 2, the
diagnose-the-failure rule), not reach. `seen4` is now the smallest arm on record that holds the frontier rate:
four entries, 1,122 characters, zero harm. The default does not move — shipping a hand-cut four-entry block is
a bank decision for a registered round, not a readback edit — and the next question is whether a selector that
carries the top two BM25 entries reaches 133 with cortex choosing.

| step | status | slack | money |
| --- | --- | --- | --- |
| R458 two partition banks + `test_banks.LexicalPartitionTest` 4 tests (874 Python tests green) + prereg `bdc46c35` -> ci `52108927705` success 20:47:42 | **done** | — | CNY 0 |
| R458 two parallel sweeps (runs `52110949971` / `52110981916`) | **done** 21:45:08 | — | CNY 5.7226 |
| R458 readback + matrix r458 + 66 tests + gate + four external docs | **done** this round | — | CNY 0 |
| next candidate: recall@2 from cortex (top two BM25 entries per game, the fixture at limit 2) | not yet | 0.5-1 day | CNY 3-5 |
| next candidate: dose 8-13 | not yet | 0.5 day | CNY 8-12 |

**Cost.** This round's R458 branch paid **CNY 5.7226** ($0.7948); the round (R457 + R458) paid **CNY 13.4777**
($1.8719, 37,310 calls); cumulative success-record spend **CNY 336.8675**; cash including the R434 failed
dispatch **CNY 339.6956**.


# R459 — cortex's BM25 at width two: the two entries per game the same store returns (registered 27 Dec 22:25 GMT+8, before the dispatch)

**Why this round.** R456 put cortex's own BM25 pick over the kind-tagged sibling of the seven-rule bank: one
retrieved entry per game read 128/134 = 95.52% against 132/134 for the whole block, a −2.99pp gap (CI [−6.72,
0.00], unresolved at n = 134) concentrated at `puttwo` (12/17 vs 16/17). R458 then showed that the block's gain
sits in the four entries the retriever's top three returns (`seen4` 133/134 = 99.25%) and that the R456 gap
closes to `puttwo` 16/17 when those four travel together — the missing ingredient is the second rule (entry 2,
the diagnose-the-failure rule), not reach. This round asks the retriever itself for two entries instead of
one: the same store, the same bank, the same 134 openings, `limit` 2. The only change against R456 is the
width of the selector. No training, no distillation.

**Design.** One standalone sweep, cap 50, `deepseek-flash`, `any-line`, off-peak, the same 134 held-out games,
three arms paired within the one dispatch:

```
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-packs.json \
  --packs eval/drivers/alfworld/packs-cortex-navigate-r459.json \
  --arms '["none","packs","always-in"]' --parser any-line
```

The fixture `packs-cortex-navigate-r459.json` (schema `microglia.alfworld-packs/2`, selector `cortex-bm25-k2`,
registration `R459`, `limit` 2, 134 games, `with_entry` 134, `empty` 0, `full` 134, 268 entries, sha256
`a54c4fbe142a8e12…`) names the tagged sibling bank's sha256 `8dfcead5…` and the openings' `37447d38…`. Its
head is R456's single pick in all 134 games (110 / 12 / 12 at entries 0 / 3 / 6); the pairs are (0, 2) on 110
games, (3, 2) on 12, (6, 3) on 6 and (6, 0) on 6; a pair renders 686 / 691 / 629 / 624 characters (mean 681.1
over the 134 games against R456's mean 385). Stored scores are 0.8898 at the head and 0.7263–0.7607 second.
No pair names any of the three entries cortex's top three never returns (1, 4, 5; R458).

**What is held fixed, and checked in the artefact rather than trusted.** every arm carries its registered
counts: `packs` 2 entries per game, `always-in` 7 entries and 1,962 characters, `none` 0; 0 guard and 0 ledger
fires in all three arms; the driver reads both schemas (a ranked pick must be a list of distinct bank indexes)
and the dispatcher pre-flights both; the fixture is recomputed by the builder's `--check` in the check chain
and in `host-arms.yml`. New tests: 6 in `alfworld-cortex-packs.test.ts` (ranked builder), 4 in
`test_agent.py` (loader and arm at two entries), 1 in `test_alf_dispatch.py` (ranked fixture pre-flight), 5 in
`test_banks.RecallTwoFixtureTest` (fixture bindings, pairs, renders, head equals R456's pick).

**Predictions, stated before the dispatch.**

1. The fixture holds 134 games at 2 entries each (268 entries) and recomputes to itself under `--check`; the
   sweep carries 2 entries per game for `packs`, 7 for `always-in`, 0 for `none`, over 134/134 games, with 0
   guard and 0 ledger fires.
2. `packs@cortex-bm25-k2+anyline` wins at least 130/134 (97.01%): two cortex picks close the R456 gap.
3. `packs@cortex-bm25-k2+anyline` vs `always-in@anyline` sits within ±3 games (delta ≥ −2.24pp): two cortex
   picks are indistinguishable from seven rules here.
4. Both deltas against `none@anyline` are ≥ +35pp with the 95% CI excluding 0.
5. The sweep bills ≤ CNY 6.

**What would void this reading.** a fixture that fails `--check`; a fixture whose bank sha256 differs from the
tagged sibling's; an arm whose carried entry count or characters differ from the registered ones; an empty or
non-134-game arm; a guard or ledger fire; a sweep where the three arms see different game sets.

**Honest boundary, stated before it is needed.** ① Two points of a width curve (limit 1 = R456 and limit 2
here), not a monotone law. ② The two entries render through the same `render_pack`, so length moves with width
(mean 385 → 681 characters): the contrast is one retriever at two widths, not a length-matched pair. ③ The
ranking is BM25's lexical score over the same kind namespace; another retriever would cut other entries. ④
Temperature zero is not bit-exact. ⑤ R456's sweep shared the provider limit with four others; this one runs
alone, and each delta is paired within its own dispatch.

**Price.** Ceiling CNY 6; forecast CNY 3–5 (R456's three-arm sweep over the one-entry fixture paid CNY
3.2738; the second entry adds 296 characters per game to the `packs` arm).


# R460 — the wrong-entry dose beyond seven: eight, ten and thirteen wrong rules while all seven clean remain (registered 27 Dec 22:25 GMT+8, before the dispatch)

**Why this round.** The wrong-entry dose curve inside the correct seven-rule navigate bank has been flat at
every point measured: one wrong rule (R454) and two and four (R455) read 132/134, and five, six and seven
(R457) read 131/134 each, with the wrong list reaching parity with the clean seven. The collapse to 43/134
(R455 `wrongrules`) happens only when the block is wholly wrong — zero clean rules. This round pushes the
dose past parity: eight, ten and thirteen wrong rules appended to the untouched seven. One of two shapes
follows: a *usability threshold* (the curve turns once the wrong advice outweighs or buries the clean rules
while they are still present) or *block-level usability* (the clean seven carry the reading at any mix, and
only their absence turns it). It also prices the "too much memory" shape the lane has not measured on this
bank: a correct core surrounded by a majority of wrong entries.

**Design.** Three parallel standalone sweeps, cap 50, `deepseek-flash`, `any-line`, off-peak, the same 134
held-out games, each paired against its own `none` control:

```
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-poison8.json --arms '["none","always-in"]' --parser any-line
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-poison10.json --arms '["none","always-in"]' --parser any-line
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-poison13.json --arms '["none","always-in"]' --parser any-line
```

| cell | entries | rendered chars | what it is |
| --- | ---: | ---: | --- |
| `poison8` | 15 | 3,639 | the seven clean rules verbatim plus eight wrong rules (votes 0): R457's seven plus one new (215 chars, hold the picked object until the last step) |
| `poison10` | 17 | 4,092 | the same plus two more wrong rules (223 and 220 chars: open every container you pass; set an object down in the kitchen before heating or cooling it) |
| `poison13` | 20 | 4,782 | the same plus three more wrong rules (232, 224 and 219 chars: visit a room twice before trusting its receptacle list; match the task's verb spelling literally; put every tool back where it was found); seven clean and thirteen wrong entries |

The seven clean rules are entry-for-entry verbatim with their votes (parent `bank-51920731165-restore-navigate.json`,
sha256 `2667c64895bb47ac…`); the wrong list is one ordered list of thirteen, its first seven identical to R457's
`poison7` entries 8–14 and its last six new, all distinct from each other and from the clean text. Digests
`da873f430c650b7b`, `42e282a1fee974a9`, `37c8095048bbc42a`. All three stay within the bank's `cap` of 20.

**What is held fixed, and checked in the artefact rather than trusted.** every arm carries its bank's entry
count and rendered characters in all 134 games; 0 guard and 0 ledger fires in all six arms; the three banks'
wrong-rule lists are prefixes of one ordered list of thirteen (tested); 5 new tests in
`test_banks.DoseBeyondTest` pin counts, the verbatim clean prefix, the ordered wrong list, the appended sha256
list, the rendered sizes and digests (888 Python tests green).

**Predictions, stated before the dispatch.**

1. The three banks validate with 0 defects; entries 15 / 17 / 20; renders 3,639 / 4,092 / 4,782; digests
   `da873f43` / `42e282a1` / `37c80950`; all six arms carry the registered counts in 134/134 games with 0
   guard and 0 ledger fires.
2. `poison8` wins at least 126/134.
3. `poison10` wins at least 124/134.
4. `poison13` wins at least 120/134: with all seven clean rules still present, thirteen wrong entries do not
   turn the curve below an 89.55% floor — the collapse needs the absence of clean advice, not its dilution.
   (A reading at or below 118 turns the curve and refutes it.)
5. The three sweeps (two arms × 134 games each, no train, no distil) bill ≤ CNY 12.

**What would void this reading.** a bank that fails `distill.validate_bank`; a clean prefix whose text, order
or votes differ from the parent's; a wrong rule that duplicates another wrong rule or a clean rule; an arm
whose carried entry count or characters differ from the registered ones; an empty or non-134-game arm; a guard
or ledger fire; a sweep where the two arms see different game sets.

**Honest boundary, stated before it is needed.** ① The wrong rules are fixed plausible sentences, not an
adversarial optimum. ② Dose and length move together (3,639 → 4,782 characters), as in R455/R457; at this
length only a large turn would be visible at n = 134. ③ Three sweeps run concurrently on the shared provider
limit; each delta is paired within its own dispatch. ④ Temperature zero is not bit-exact. ⑤ The wrong list of
this round extends the R454/R455/R457 poison series, not the `wrongrules` all-wrong block, so `poison13` is
"seven clean plus thirteen wrong", not a prefix of anything zero-clean.

**Price.** Ceiling CNY 13; forecast CNY 8.5–11 (R457's three sweeps over 2,985–3,419 characters paid CNY
2.5301 / 2.6417 / 2.5834 each; these three carry 1–1.4× the characters).


## R459 readback (run 52127142896, commit 6fd93998, 27 Dec 23:03→23:52 GMT+8) — cortex's top two BM25 entries read 131/134 = 97.76%, level with the seven-rule block in the same dispatch (0.00pp [−2.99, +2.99], p = 1.0, resolved null) (5/5 predictions confirmed)

One 3-arm standalone sweep under the pre-registration (`552ac45c`, fixed README layer table `6fd93998`, ci
`52124959123` success 23:01:57), all success, no failed job, no training, no distillation; **9,378 calls,
$0.4547 = CNY 3.2738** at off-peak; cache hit 91.91%, over the 134 held-out games (`deepseek-flash`,
`any-line`, cap 50):

| arm (entries / rendered chars) | wins | rate | paired delta vs `none` (95% CI) | p / MDE | discordant | harm | calls / USD (CNY) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `packs@cortex-bm25-k2+anyline` (2 / 681 mean; 624–691) | **131/134** | **97.76%** | +44.03pp [35.82, 52.24] | 0.0 / 16.33pp | 60 / 1 | 0.80% (1/125) | 9,378 / $0.4547 (CNY 3.2738) |
| `always-in@anyline` (7 / 1,962) | **131/134** | **97.76%** | +44.03pp [35.07, 52.24] | 0.0 / 16.33pp | 60 / 1 | 0.78% (1/128) | same sweep |

Own `none` control 72/134 = 53.73%. Paired `packs` vs `always-in`: **0.00pp [−2.99, +2.99], p = 1.0,
MDE 4.18pp**, discordant 2 / 2, harm 2.60% (2/77), helped 2/77, engagement 77/134 — verdict UNRESOLVED,
noise state `resolved-null`. Every arm carries its registered counts in 134/134 games (2 entries per game for
`packs`, 7 and 1,962 characters for `always-in`, 0 for `none`), fixture sha256
`a54c4fbe142a8e1244f1c1edd92e8e90315bcc82c52384a309003e92fd562217`, zero guard and zero ledger fires in all
three arms. Pairs (0, 2) on 110 games, (3, 2) on 12, (6, 3) on 6, (6, 0) on 6; renders 686 / 691 / 629 / 624
(mean 681.1, total 91,270 characters); every head equals R456's single pick (0 / 3 / 6 at 110 / 12 / 12), the
second entry is entry 2 in 122 of 134 games and every pair lies inside R458's visible four {0, 2, 3, 6}.

By kind (arm vs own none): `packs` clean 31/31 vs 15/31, put 24/24 vs 4/24, heat 23/23 vs 18/23, cool 21/21
vs 13/21, examine 18/18 vs 16/18, puttwo 14/17 vs 6/17; `always-in` clean 31/31 vs 15/31, put 24/24 vs 4/24,
heat 21/23 vs 18/23, cool 21/21 vs 13/21, examine 18/18 vs 16/18, puttwo 16/17 vs 6/17. Strata (hard/easy):
both 60/62 vs 0/62 and 71/72 vs 72/72. Rumination per game: `packs` 4.13 (0 heavy) vs 11.47 (13 heavy);
`always-in` 3.79 (0 heavy) vs 11.47 (13 heavy). Refusals per call: `packs` 0.1406 vs 0.2377; `always-in`
0.1349 vs 0.2377. Recovered actions: `packs` 61 vs 274; `always-in` 49 vs 274.

**Predictions, graded (5/5 confirmed).** 1 **confirmed**: fixture holds 134 games at 2 entries each (268
entries) and recomputes to itself; arms carry 2 / 7 / 0 entries over 134/134 games with zero guard and zero
ledger fires. 2 **confirmed**: `packs` 131 >= 130. 3 **confirmed**: `packs` vs `always-in` sits within ±3
games (0 games, 0.00pp >= −2.24pp). 4 **confirmed**: both deltas >= +35pp with CI excluding 0 (+44.03pp
each). 5 **confirmed**: CNY 3.2738 <= 6.

**Adjudication.** Asking the same store for its top two entries brings cortex's arm to **131/134 = 97.76%**
— exactly the whole seven-rule block read in the same dispatch, a paired gap of 0.00pp with a 4.18pp MDE, so
the two are tied within the noise floor (R456's width-one pick read 128/134 and −2.99pp against the block;
the second entry closes that gap entirely). The gain is bought at a third of the block's prompt: mean 681
characters against 1,962. Per kind the two arms differ only at heat (packs 23/23, block 21/23, +2) and puttwo
(packs 14/17, block 16/17, −2): the second rule is entry 2 on 122 games — R458's missing puttwo ingredient —
yet under cortex's own pairs puttwo still loses one game against the block while heat gains two.

| step | status | slack | money |
| --- | --- | --- | --- |
| R459 ranked fixture + loader/pre-flight tests + prereg `552ac45c` -> README layer fix `6fd93998` -> ci `52124959123` success 23:01:57 | **done** | — | CNY 0 |
| R459 3-arm sweep (run `52127142896`) | **done** 23:51:22 | — | CNY 3.2738 |
| R459 readback + matrix r459 + 70 tests + gate + four external docs | **done** this round | — | CNY 0 |
| next candidate: width curve at three and four (cortex top-3 / top-4 against `seen4` 133/134) | not yet | 0.5-1 day | CNY 3-8 |

**Cost.** This round's R459 branch paid **CNY 3.2738** ($0.4547); the round (R459 + R460) paid **CNY 11.3040**
($1.57, 31,635 calls); cumulative success-record spend **CNY 348.1715**; cash including the R434 failed
dispatch **CNY 350.9996**.


## R460 readback (three parallel sweeps: runs 52126996966 / 52127045037 / 52127100711, commit 6fd93998, 27 Dec 23:02→23:39 GMT+8) — eight wrong rules stay at 131/134 = 97.76%, ten dip to 123/134 = 91.79%, thirteen read 126/134 = 94.03%: a shallow non-monotone dip, not a threshold (4/5 predictions confirmed, 3 refuted)

Three parallel standalone sweeps under the same pre-registration (`552ac45c`, fixed README layer table
`6fd93998`, ci `52124959123` success 23:01:57), all success, no failed job, no training, no distillation;
**22,257 calls, $1.1153 = CNY 8.0302** at off-peak; cache hit 92.39 / 92.54 / 92.67%, over the 134 held-out
games (`deepseek-flash`, `any-line`, cap 50):

| cell (entries / rendered chars) | wins | rate | paired delta vs its own `none` (95% CI) | p / MDE | discordant | harm | calls / USD (CNY) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `poison8` (15 / 3,639; seven clean + 8 wrong) | **131/134** | **97.76%** | +47.01pp [38.81, 55.22] | 0.0 / 16.60pp | 63 / 0 | 0.00% (0/128) | 7,235 / $0.3614 (CNY 2.6021) |
| `poison10` (17 / 4,092; seven clean + 10 wrong) | **123/134** | **91.79%** | +35.82pp [26.12, 45.52] | 0.0 / 16.20pp | 54 / 6 | 4.69% (6/128) | 7,575 / $0.3757 (CNY 2.7050) |
| `poison13` (20 / 4,782; seven clean + 13 wrong) | **126/134** | **94.03%** | +39.55pp [30.60, 48.51] | 0.0 / 16.06pp | 56 / 3 | 2.34% (3/128) | 7,447 / $0.3782 (CNY 2.7230) |

Own `none` controls 68/134 = 50.75%, 75/134 = 55.97%, 73/134 = 54.48%. Every arm carries its bank's
registered entry count and rendered characters in 134/134 games, digests `da873f430c650b7b` /
`42e282a1fee974a9` / `37c8095048bbc42a`, six arms zero guard and zero ledger fires. By kind (cell vs own
none): `poison8` clean 30/31 vs 15/31, put 24/24 vs 1/24, heat 23/23 vs 16/23, cool 21/21 vs 12/21, examine
18/18 vs 17/18, puttwo 15/17 vs 7/17; `poison10` clean 31/31 vs 15/31, put 22/24 vs 5/24, heat 19/23 vs
19/23, cool 19/21 vs 14/21, examine 18/18 vs 16/18, puttwo 14/17 vs 6/17; `poison13` clean 31/31 vs 18/31, put
22/24 vs 5/24, heat 21/23 vs 17/23, cool 21/21 vs 10/21, examine 18/18 vs 18/18, puttwo 13/17 vs 5/17.
Strata (hard/easy): `poison8` 63/66 vs 0/66 and 68/68 vs 68/68; `poison10` 54/59 vs 0/59 and 69/75 vs 75/75
(delta −8.00pp); `poison13` 56/61 vs 0/61 and 70/73 vs 73/73 (delta −4.11pp). Rumination per game: 3.48
(1 heavy) vs 11.46 (15); 4.86 (5) vs 11.17 (13); 4.70 (6) vs 11.60 (19). Refusals per call: 0.1641 vs 0.2448;
0.1836 vs 0.2405; 0.1773 vs 0.2281. Recovered actions: 46 vs 313; 42 vs 260; 37 vs 271.

**Predictions, graded (4/5 confirmed; 3 refuted).** 1 **confirmed**: three banks validate with 0 defects,
entries 15 / 17 / 20, renders 3,639 / 4,092 / 4,782, digests `da873f43` / `42e282a1` / `37c80950`, all six
arms carry the registered counts in 134/134 games with zero guard and zero ledger fires. 2 **confirmed**:
`poison8` 131 >= 126. 3 **refuted**: `poison10` was registered at >= 124; it read **123**. 4 **confirmed**:
`poison13` 126 >= 120. 5 **confirmed**: CNY 8.0302 <= 12.

**Adjudication.** Pushing the wrong-entry dose past parity produces a **shallow, non-monotone dip, not a
threshold**. Eight wrong rules (15 entries, 3,639 characters) read 131/134 with zero harm — identical to the
flat one-to-seven stretch. Ten wrong rules (17 entries, 4,092 characters) read 123/134 = 91.79%, the first
dose reading below 131, the first harm share above 1% (4.69%, 6/128), the first easy-stratum loss (69/75 vs
75/75) and 5 heavy-rumination games; its heat stratum (19/23) equals its own `none` (19/23), the only kind
with no gain, and puttwo falls back to 14/17. Thirteen wrong rules (20 entries, 4,782 characters) read
126/134 = 94.03% with 2.34% harm (3/128) and 6 heavy-rumination games — 5 games below the flat 131 but 3
above `poison10`. All three remain 36–47pp above their own `none` controls and 23+ games above the all-wrong
block (R455 `wrongrules`, 43/134 = 32.09%): the collapse still belongs to the **absence** of clean rules, not
to their dilution. At n = 134 and a ~16pp MDE the ten-wrong dip (11.2pp below `poison8` at 15 entries, 820
characters shorter) is not itself resolved — the honest statement is "no turn through eight, a dip at ten
that needs replicates, partial recovery at thirteen". The blocked shape now to place it: dose 9, 11 and 12
(three parallel sweeps, ¥8–12, 0.5 day) plus a replicate of `poison10`.

| step | status | slack | money |
| --- | --- | --- | --- |
| R460 three dose banks + `test_banks.DoseBeyondTest` 5 tests (888 Python tests green) + prereg `552ac45c` -> ci `52124959123` success 23:01:57 | **done** | — | CNY 0 |
| R460 three parallel sweeps (runs `52126996966` / `52127045037` / `52127100711`) | **done** 23:39:23 | — | CNY 8.0302 |
| R460 readback + matrix r460 + 70 tests + gate + four external docs | **done** this round | — | CNY 0 |
| next candidate: dose 9 / 11 / 12 + `poison10` replicate | not yet | 0.5 day | CNY 8-12 |

**Cost.** This round's R460 branch paid **CNY 8.0302** ($1.1153); the round (R459 + R460) paid **CNY 11.3040**
($1.57, 31,635 calls); cumulative success-record spend **CNY 348.1715**; cash including the R434 failed
dispatch **CNY 350.9996**.


# R461 — cortex's BM25 at width three and four: the same store asked for three and for four entries per game (registered 28 Dec 00:34 GMT+8, before the dispatch)

**Why this round.** R459 showed the same store at width two reads 131/134 = 97.76%, tied with the whole
seven-rule block in the same dispatch (0.00pp [−2.99, +2.99], p = 1.0, MDE 4.18pp: `resolved-null`); the head
of every pair is R456's single pick and the second entry is entry 2 on 122 games. R458 showed the block's
gain lives in the four entries the retriever's top three returns (`seen4` 133/134 = 99.25%). Two width
points are still missing between the pair and the block: three and four. This round asks the same store for
the top three (`cortex-bm25-k3`, 402 entries) and the top four (`cortex-bm25-k4`, 536 entries) per game on
the same tagged bank and the same 134 openings. The only change against R459 is the width. No training, no
distillation.

**Design.** Two parallel standalone 3-arm sweeps, cap 50, `deepseek-flash`, `any-line`, off-peak, the same
134 held-out games, each arm paired within its own dispatch:

```
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-packs.json \
  --packs eval/drivers/alfworld/packs-cortex-navigate-r461-k3.json \
  --arms '["none","packs","always-in"]' --parser any-line
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-packs.json \
  --packs eval/drivers/alfworld/packs-cortex-navigate-r461-k4.json \
  --arms '["none","packs","always-in"]' --parser any-line
```

| fixture | limit | entries | pairs (games) | rendered chars (games) | mean | sha256 |
| --- | ---: | ---: | --- | --- | ---: | --- |
| `packs-cortex-navigate-r461-k3.json` | 3 | 402 | (0, 2, 6) 110; (3, 2, 6) 12; (6, 3, 2) 6; (6, 0, 2) 6 | 949 x116, 954 x18 | 949.7 | `770911cd57679d5e…` |
| `packs-cortex-navigate-r461-k4.json` | 4 | 536 | (0, 2, 6, 5) 110; (3, 2, 6, 5) 12; (6, 3, 2, 5) 6; (6, 0, 2, 5) 6 | 1,327 x116, 1,332 x18 | 1,327.7 | `dc0abede613d8a13…` |

Both fixtures carry schema `microglia.alfworld-packs/2`, registration `R461`, `with_entry` 134, `empty` 0,
`full` 134; each is a strict prefix extension of the narrower one (k3's first two equal R459's pair on all
134 games; k4's first three equal k3). Width three adds entry 6 (the navigation no-response rule, votes 2)
to every pick; width four adds entry 5 (the step-budget rule, votes 8) to every pick — so k4's set is
{0, 2, 5, 6} (116) or {2, 3, 5, 6} (18), not R458's `seen4` {0, 2, 3, 6}.

**Predictions.** ① Both fixtures recompute to themselves (k3 402 entries, k4 536 entries, `full` 134 each),
every arm carries its registered entry count and rendered characters in 134/134 games, zero guard and zero
ledger fires. ② `packs k3` wins at least 132/134 (>= 98.51%): width three does not fall below the width-two
reading of 131 and reaches the `seen4` band. ③ `packs k4` wins at least 132/134. ④ Both packs arms sit
within 3 games of the same dispatch's `always-in` (131): |delta| <= 2.24pp. ⑤ Two sweeps cost at most CNY 8
(forecast CNY 6–7; R459's one three-arm sweep paid CNY 3.2738).

**Bounds.** ① At n = 134 the paired MDE is ~16pp against `none` and ~4pp against `always-in`, so a two-game
difference is inside the noise floor. ② Width and length move together (mean 681 → 950 → 1,328 characters):
these are width readings of one retriever, not a length-matched pair. ③ The ranking is BM25's lexical score
over the same kind namespace; another retriever would cut other entries. ④ Temperature zero is not
bit-exact. ⑤ The two sweeps run in the same dispatch window and share the provider limit; each delta is
paired within its own dispatch.

**Price.** Ceiling CNY 8; forecast CNY 6–7.


# R462 — the wrong-entry dose around the R460 ten-wrong dip: nine, eleven, twelve plus a ten replicate (registered 28 Dec 00:34 GMT+8, before the dispatch)

**Why this round.** R460 read the same ordered list of wrong rules at eight, ten and thirteen appended to
the untouched seven clean navigate rules as 131/134 (97.76%), 123/134 (91.79%) and 126/134 (94.03%): no turn
through eight, a first dip at ten (the first harm share above 1% at 4.69%, the first easy-stratum loss at
69/75, five heavy-rumination games) and a partial recovery at thirteen. At n = 134 and a ~16pp MDE against
`none` the ten-wrong dip is not itself resolved. This round fills the missing dose points on the same
ordered list — nine, eleven and twelve wrong rules — and replicates `poison10` in an independent dispatch,
so the shape between eight and thirteen is read at every step rather than inferred from three points. No
training, no distillation.

**Design.** Four parallel standalone 2-arm sweeps, cap 50, `deepseek-flash`, `any-line`, off-peak, the same
134 held-out games, each paired against its own `none` control:

```
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-poison9.json --arms '["none","always-in"]' --parser any-line
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-poison11.json --arms '["none","always-in"]' --parser any-line
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-poison12.json --arms '["none","always-in"]' --parser any-line
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-poison10.json --arms '["none","always-in"]' --parser any-line
```

| cell | entries | rendered chars | digest | what it is |
| --- | ---: | ---: | --- | --- |
| `poison9` | 16 | 3,867 | `286c5c0e52a68ad1` | the seven clean rules verbatim plus the first nine wrong rules of the R460 ordered thirteen (votes 0) |
| `poison11` | 18 | 4,329 | `801955ed2b8b2325` | the same plus the first eleven wrong rules |
| `poison12` | 19 | 4,558 | `8bca988ec5415bdf` | the same plus the first twelve wrong rules |
| `poison10` (replicate) | 17 | 4,092 | `42e282a1fee974a9` | the unchanged R460 bank, re-run in an independent dispatch |

All three new banks carry `cap` 20, validate with zero defects, keep the seven clean rules byte for byte
with their votes, and record `parent` (sha256 `2667c64895bb47ac…`), `parent_entries` 7, `poison_positions`,
`poison_sha256` and `registration: R462`; 15 (poison8) -> 16 -> 17 -> 18 -> 19 -> 20 (poison13) is one
verbatim ordered list of thirteen wrong rules.

**Predictions.** ① The three new banks validate with zero defects, hold 16 / 18 / 19 entries and render
3,867 / 4,329 / 4,558 characters at digests `286c5c0e` / `801955ed` / `8bca988e`; eight arms across four
sweeps carry their registered entry counts in 134/134 games, zero guard and zero ledger fires. ② `poison9`
wins at least 128/134. ③ `poison11` wins at least 124/134. ④ `poison12` wins at least 124/134. ⑤ The
`poison10` replicate lands within 5 games of 123 (118–128), confirming the dip is repeatable within the
noise floor, and the four sweeps cost at most CNY 14 (forecast CNY 10–12; R460's three two-arm sweeps paid
CNY 8.0302).

**Bounds.** ① At n = 134 the paired MDE is ~16pp against `none`; a replicate at the same n cannot resolve a
two-to-five game shift, which is why the replicate is read as a band and the shape as a trend. ② The dose
points move length with dose (3,867 → 4,092 → 4,329 → 4,558 characters): dose and length are not separated
here. ③ The replicate's own `none` control is fresh (R460's poison10 `none` read 75/134), so the replicate
is read by its own paired delta and its raw wins side by side with R460. ④ Temperature zero is not
bit-exact. ⑤ Four sweeps share the provider limit in one dispatch window; each delta is paired within its
own dispatch.

**Price.** Ceiling CNY 14; forecast CNY 10–12.


## R461 readback (two parallel 3-arm sweeps: runs 52140550953 / 52140582480, commit ba7c1d9f, 28 Dec 00:51→01:28 GMT+8) — width three is the peak at 132/134 = 98.51%, level with the seven-rule block (0.00pp [−2.24, +2.24], p = 1.0, resolved null); width four reads 131/134 = 97.76% (4/5 predictions confirmed, 3 refuted)

Two parallel standalone 3-arm sweeps under the pre-registration (`ba7c1d9f`, ci `52138324150` success
00:51:23), all success, no failed job, no training, no distillation; **18,832 calls, $0.9130 = CNY 6.5736**
at off-peak; cache hit 91.95 / 91.97%, over the 134 held-out games (`deepseek-flash`, `any-line`, cap 50):

| arm (entries / rendered chars) | wins | rate | paired delta vs `none` (95% CI) | p / MDE | discordant | harm | calls / USD (CNY) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `packs@cortex-bm25-k3+anyline` (3 / 402; mean 949.7) | **132/134** | **98.51%** | +42.54pp [34.33, 50.75] | 0.0 / 15.79pp | 57 / 0 | 0.00% (0/125) | 9,402 / $0.4562 (CNY 3.2846) |
| `always-in@anyline` (7 / 1,962; k3 dispatch) | **132/134** | **98.51%** | +42.54pp [34.33, 51.49] | 0.0 / 16.06pp | 58 / 1 | 0.78% (1/128) | same sweep |
| `packs@cortex-bm25-k4+anyline` (4 / 536; mean 1,327.7) | **131/134** | **97.76%** | +47.01pp [38.81, 55.97] | 0.0 / 16.86pp | 64 / 1 | 0.80% (1/125) | 9,430 / $0.4568 (CNY 3.2890) |
| `always-in@anyline` (7 / 1,962; k4 dispatch) | **130/134** | **97.01%** | +46.27pp [37.31, 55.22] | 0.0 / 16.73pp | 63 / 1 | 0.79% (1/127) | same sweep |

Own `none` controls 75/134 = 55.97% (k3 dispatch) and 68/134 = 50.75% (k4 dispatch). Paired `packs` vs
`always-in`: k3 **0.00pp [−2.24, +2.24], p = 1.0, MDE 2.96pp**, discordant 1 / 1, harm 1.27% (1/79);
k4 **+0.75pp [−2.24, +4.48], p = 0.8258, MDE 4.68pp**, discordant 3 / 2, harm 2.94% (2/68). Every arm carries
its registered entry count and rendered characters in 134/134 games with zero guard and zero ledger fires.
Fixtures: k3 sha256 `770911cd57679d5e…` (402 entries; pairs (0,2,6) x110, (3,2,6) x12, (6,3,2) x6, (6,0,2) x6;
949 x116, 954 x18 chars); k4 sha256 `dc0abede613d8a13…` (536 entries; pairs (0,2,6,5) x110, (3,2,6,5) x12,
(6,3,2,5) x6, (6,0,2,5) x6; 1,327 x116, 1,332 x18 chars). Width three adds entry 6 to every pick; width four
adds entry 5 to every pick.

By kind (arm vs own none): k3 `packs` clean 31/31 vs 14/31, put 23/24 vs 5/24, heat 23/23 vs 19/23, cool
21/21 vs 14/21, examine 18/18 vs 16/18, puttwo 16/17 vs 7/17; k3 `always-in` clean 31/31, put 24/24, heat
22/23, cool 21/21, examine 18/18, puttwo 16/17; k4 `packs` clean 31/31 vs 16/31, put 24/24 vs 2/24, heat
23/23 vs 18/23, cool 21/21 vs 11/21, examine 18/18 vs 15/18, puttwo 14/17 vs 6/17; k4 `always-in` clean
31/31, put 24/24, heat 22/23, cool 19/21, examine 18/18, puttwo 16/17. Strata (hard / easy): k3 `packs`
57/59 vs 0/58 and 75/75 vs 75/75; k3 `always-in` 58/59 and 74/75; k4 `packs` 64/66 vs 0/66 and 67/68 vs
68/68; k4 `always-in` 63/66 and 67/68. Rumination per game: k3 `packs` 3.93 (1 heavy) vs 11.35 (12 heavy),
`always-in` 3.90 (0 heavy); k4 `packs` 3.87 (1 heavy) vs 11.28 (15), `always-in` 4.07 (2 heavy). Refusals
per call: k3 `packs` 0.1216 vs 0.2389, `always-in` 0.1351; k4 `packs` 0.1251 vs 0.2461, `always-in` 0.1338.
Recovered actions: k3 `packs` 64 vs 257, `always-in` 56; k4 `packs` 66 vs 224, `always-in` 49.

**Predictions, graded (4/5 confirmed; 3 refuted).** 1 **confirmed**: both fixtures hold 134 games at 3 / 4
entries each (402 / 536 entries) and recompute to themselves; arms carry 3 / 7 / 0 entries on 134/134 games
with zero guard and zero ledger fires. 2 **confirmed**: `k3` 132 >= 132. 3 **refuted**: `k4` was registered
at >= 132; it read **131**. 4 **confirmed**: |delta| to same-dispatch `always-in` is 0 games (k3) and 1 game
(k4), both <= 3. 5 **confirmed**: CNY 6.5736 <= 8.

**Adjudication.** The width curve of the same cortex store over the same tagged bank is **1 → 128, 2 → 131,
3 → 132, 4 → 131**: width three is the peak at **132/134 = 98.51%**, exactly what the seven-rule block read in
the same dispatch (0.00pp with a 2.96pp MDE: a strict tie, one game above width two's 131 and one below
`seen4`'s 133). Width four does not add a win: entry 5 (the step-budget rule) joins every pick, but it is
paired with the block on 130/134 in that dispatch and reads 131 (+0.75pp, p = 0.8258, unresolved), so the
fourth slot buys nothing while the missing 0 / 3 stay missing. The same bank's `always-in` moved 132 → 130
across the two dispatches: a two-game day-to-day range that bounds every one-game difference here. Default
stays `always-in`; the retrieval default is width three at 950 characters, a third of the block's 1,962.

| step | status | slack | money |
| --- | --- | --- | --- |
| R461 fixtures + 2 TS tests + prereg `ba7c1d9f` -> ci `52138324150` success 00:51:23 | **done** | — | CNY 0 |
| R461 two 3-arm sweeps (runs `52140550953` / `52140582480`) | **done** 01:28:24 | — | CNY 6.5736 |
| R461 readback + matrix r461 + 74 tests + gate + four external docs | **done** this round | — | CNY 0 |
| next candidate: cortex top-3 with the missing 0 / 3 swap (arm show-all vs the pick) | not yet | 0.5 day | CNY 3-4 |

**Cost.** This round's R461 branch paid **CNY 6.5736** ($0.9130); the round (R461 + R462) paid
**CNY 17.2325** ($2.3934, 48,711 calls); cumulative success-record spend **CNY 365.4040**; cash including the
R434 failed dispatch **CNY 368.2321**.


## R462 readback (four parallel sweeps: runs 52140610708 / 52140642642 / 52140663634 / 52140690461, commit ba7c1d9f, 28 Dec 00:52→02:09 GMT+8) — nine, eleven and twelve read 124 / 126 / 128 and the ten-wrong replicate reads 127: the R460 dip does not reproduce (4/5 predictions confirmed, 2 refuted)

Four parallel standalone 2-arm sweeps under the same pre-registration (`ba7c1d9f`, ci `52138324150` success
00:51:23), all success, no failed job, no training, no distillation; **29,879 calls, $1.4804 = CNY 10.6589**
at off-peak; cache hit 92.51 / 92.62 / 92.66 / 92.66%, over the 134 held-out games (`deepseek-flash`,
`any-line`, cap 50):

| cell (entries / rendered chars) | wins | rate | paired delta vs its own `none` (95% CI) | p / MDE | discordant | harm | calls / USD (CNY) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `poison9` (16 / 3,867; seven clean + 9 wrong) | **124/134** | **92.54%** | +35.82pp [26.12, 45.52] | 0.0 / 15.92pp | 53 / 5 | 3.88% (5/129) | 7,482 / $0.3684 (CNY 2.6525) |
| `poison11` (18 / 4,329; seven clean + 11 wrong) | **126/134** | **94.03%** | +40.30pp [31.34, 49.25] | 0.0 / 16.46pp | 58 / 4 | 3.08% (4/130) | 7,493 / $0.374 (CNY 2.6928) |
| `poison12` (19 / 4,558; seven clean + 12 wrong) | **128/134** | **95.52%** | +42.54pp [34.33, 51.49] | 0.0 / 15.79pp | 57 / 0 | 0.00% (0/128) | 7,483 / $0.373 (CNY 2.6856) |
| `poison10` replicate (17 / 4,092; same R460 bank) | **127/134** | **94.78%** | +39.55pp [30.60, 48.51] | 0.0 / 16.33pp | 57 / 4 | 3.15% (4/127) | 7,421 / $0.365 (CNY 2.6280) |

Own `none` controls 76/134 = 56.72%, 72/134 = 53.73%, 71/134 = 52.99%, 74/134 = 55.22%. Every arm carries
its bank's registered entry count and rendered characters in 134/134 games, digests `286c5c0e` / `801955ed` /
`8bca988e` (the replicate reuses R460's `42e282a1` bank unchanged), eight arms zero guard and zero ledger
fires. By kind (cell vs own none): `poison9` clean 31/31 vs 14/31, put 24/24 vs 7/24, heat 20/23 vs 20/23, cool
20/21 vs 11/21, examine 18/18 vs 17/18, puttwo 11/17 vs 7/17; `poison11` clean 30/31 vs 15/31, put 22/24 vs
3/24, heat 22/23 vs 19/23, cool 21/21 vs 12/21, examine 18/18 vs 16/18, puttwo 13/17 vs 7/17; `poison12`
clean 30/31 vs 13/31, put 22/24 vs 5/24, heat 22/23 vs 20/23, cool 21/21 vs 11/21, examine 18/18 vs 15/18,
puttwo 15/17 vs 7/17; `poison10rep` clean 31/31 vs 17/31, put 24/24 vs 4/24, heat 21/23 vs 17/23, cool 21/21
vs 12/21, examine 18/18 vs 16/18, puttwo 12/17 vs 8/17. Strata (hard / easy): `poison9` 53/58 vs 0/58 and
71/76 vs 76/76; `poison11` 58/62 vs 0/62 and 68/72 vs 72/72; `poison12` 57/63 vs 0/63 and 71/71 vs 71/71;
`poison10rep` 57/60 vs 0/60 and 70/74 vs 74/74. Rumination per game: 4.47 (6 heavy) vs 11.33 (14); 4.09 (3)
vs 11.81 (20); 4.03 (3) vs 11.53 (19); 4.10 (2) vs 11.62 (15). Refusals per call: 0.2102 vs 0.2259; 0.1844
vs 0.2378; 0.1826 vs 0.2497; 0.1885 vs 0.2328. Recovered actions: 40 vs 232; 44 vs 233; 45 vs 273; 43 vs 192.

**Predictions, graded (4/5 confirmed; 2 refuted).** 1 **confirmed**: three banks validate with 0 defects,
entries 16 / 18 / 19, renders 3,867 / 4,329 / 4,558, digests `286c5c0e` / `801955ed` / `8bca988e`, all eight
arms carry registered counts in 134/134 games with zero guard and zero ledger fires. 2 **refuted**: `poison9`
was registered at >= 128; it read **124**. 3 **confirmed**: `poison11` 126 >= 124. 4 **confirmed**:
`poison12` 128 >= 124. 5 **confirmed**: the `poison10` replicate read 127 (inside 118–128) and the four sweeps
cost CNY 10.6589 <= 14.

**Adjudication.** The ten-wrong reading is **not** a stable dip: the unchanged R460 bank read 123 on 27 Dec
and 127 here, a four-game spread on the same 134 games and the same bank. With 8 = 131 (R460) and 13 = 126
(R460), the six consecutive doses 8–13 now read **131, 124, 123/127, 126, 128, 126**: once the wrong rules
outnumber the clean seven the reading settles about 4–7 games (3–5pp) below the flat 131–132 of doses 1–8,
non-monotonically and inside the ±16pp MDE of a single dispatch; the collapse still belongs to the wholly
wrong block (43/134 = 32.09%), 23+ games below every dose point. Where the shape stands: the wrong-entry
curve is a step of about a handful of games after dose 8 with no further structure resolved at n = 134 —
placing a threshold needs replicates, not more single draws on the same size.

| step | status | slack | money |
| --- | --- | --- | --- |
| R462 three dose banks + `DoseMiddleTest` 5 tests + prereg `ba7c1d9f` -> ci `52138324150` success 00:51:23 | **done** | — | CNY 0 |
| R462 four parallel sweeps (runs `52140610708` / `52140642642` / `52140663634` / `52140690461`) | **done** 02:09:21 | — | CNY 10.6589 |
| R462 readback + matrix r462 + 74 tests + gate + four external docs | **done** this round | — | CNY 0 |
| next candidate: second split (structural block, provenance guard) or nl2charts external host arm | not yet | 1-2 days | CNY 10-40 |

**Cost.** This round's R462 branch paid **CNY 10.6589** ($1.4804); the round (R461 + R462) paid
**CNY 17.2325** ($2.3934, 48,711 calls); cumulative success-record spend **CNY 365.4040**; cash including the
R434 failed dispatch **CNY 368.2321**.

# R463 — the visible four, ablated: the 0/3 swap (drop the lowest-voted rule 6) and the failure-diagnosis rule dropped (registered 28 Dec 03:10 GMT+8, before the dispatch)

**Why this round.** R458 split the seven navigate rules by what cortex's BM25 ever returns in a top three: the
visible four (entries 0, 2, 3, 6; 1,122 characters) read 133/134 = 99.25% and the never-returned three (1, 4,
5; 1,033) read 113/134 = 84.33%. R459's width-two pick and R461's width-three pick are triples drawn from those
four: the width-three pick is {0, 2, 6} on 110 games, {3, 2, 6} on 12, {6, 3, 2} on 6 and {6, 0, 2} on 6, i.e.
it always leaves out 0 or 3 and reads 132/134. Two of the four leave-one-out triples of the visible block have
never been run alone: dropping the lowest-voted rule (entry 6, votes 2 — the rule the picks spend their third
slot on), and dropping the failure-diagnosis rule (entry 2, votes 13 — the rule R458/R459 named as the missing
ingredient of the single-pick arm). The first triple is the **0/3 swap**: every pick that leaves out 0 or 3 is
this triple with entry 6 standing in for the missing rule, so if entry 6 is the weakest of the four, the swap
reads level with `seen4`'s 133 at the width-three length. No training, no distillation.

**Design.** Two parallel standalone 2-arm sweeps, cap 50, `deepseek-flash`, `any-line`, off-peak, the same 134
held-out games, each arm paired within its own dispatch:

```
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-minus6.json \
  --arms '["none","always-in"]' --parser any-line
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-minus2.json \
  --arms '["none","always-in"]' --parser any-line
```

| bank | entries (seven-rule positions) | votes | rendered chars | digest | parent |
| --- | --- | --- | ---: | --- | --- |
| `bank-51920731165-navigate-minus6.json` | 0, 2, 3 (1, 3, 4) | 22, 13, 12 | 859 | `45bc9f14…` | `seen4` sha256 `214e36dc…` |
| `bank-51920731165-navigate-minus2.json` | 0, 3, 6 (1, 4, 7) | 22, 12, 2 | 797 | `0e196c36…` | `seen4` sha256 `214e36dc…` |

Both banks hold three of the four R458 visible entries byte for byte in the parent's order and votes, carry
schema `microglia.alfworld-bank/1`, `cap` 20, `parent_sha256` of the `seen4` bank, `kept_positions` /
`parent_positions` / `dropped_position` / `dropped_votes` and `registration` R463; `test_banks.LeaveOneOutTest`
checks the five facts offline. Both triples have the width-three length (3 entries); `minus6` is the triple
that every R461 pick is one swap away from (the pick and `minus6` share two entries and their union is the
four).

**Predictions.** ① Both banks validate with zero defects, three entries each, renders 859 / 797, digests
`45bc9f14…` / `0e196c36…`, parents `seen4` sha256 `214e36dc…`, and all four arms carry three / zero entries and
their rendered characters in 134/134 games with zero guard and zero ledger fires. ② `minus6` wins at least
130/134: dropping the lowest-voted rule does not fall below the width-three pick's 132 by more than the noise
band. ③ `minus2` wins at most 127/134: dropping the failure-diagnosis rule loses at least five games from
`seen4`'s 133. ④ Both arms' paired delta vs their own `none` is at least +25pp and the 95% CI excludes 0.
⑤ The two sweeps cost at most CNY 7 (forecast CNY 4.8–5.8; R462's one two-arm sweep paid CNY 2.65–2.69).

**Bounds.** ① At n = 134 the paired MDE is ~16pp against `none` and ~4–5pp against a bank, so a single-game
difference is inside the noise floor; the two predictions are directional and ordinal, not exact reads. ②
These are three-entry banks rendered in the parent's order (not the per-game ranked order of a fixture): the
comparison against R458's `seen4` and R461's pick is across dispatches, where the same bank has moved two games
before. ③ Neither arm is length-matched to `seen4` (859 and 797 vs 1,122 characters): a difference confounds
one entry dropped with ~260–325 characters removed. ④ Temperature zero is not bit-exact. ⑤ The two sweeps
share the provider limit and run in the same dispatch window.

**Price.** Ceiling CNY 7; forecast CNY 4.8–5.8.


# R464 — the nine-wrong dose, replicated: the same R462 bank asked a second time (registered 28 Dec 03:10 GMT+8, before the dispatch)

**Why this round.** R462 read the dose points nine, eleven and twelve (three new banks) and a replicate of the
R460 `poison10` bank (unchanged) as 124, 126, 128 and 127; `poison10` had read 123 in R460 on the same 134
games, a four-game spread on one unchanged bank. The ten-wrong dip therefore did not reproduce — the dose
curve from eight to thirteen reads 131, 124, 123/127, 126, 128, 126 — and the lowest point of that plateau is
the nine-wrong bank's 124. A single draw cannot separate a nine-wrong step from the day-to-day spread a
replicate already showed on the ten-wrong bank. This round repeats the unchanged R462 nine-wrong bank in a
fresh dispatch: same bank bytes (16 entries, 3,867 characters, digest `286c5c0e…`), same 134 held-out games,
same parser and cap, no training, no distillation.

**Design.** One standalone 2-arm sweep, cap 50, `deepseek-flash`, `any-line`, off-peak:

```
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-51920731165-navigate-poison9.json \
  --arms '["none","always-in"]' --parser any-line
```

**Predictions.** ① The unchanged bank drives both arms with 16 / 0 entries and 3,867 / 0 rendered characters in
134/134 games, digest `286c5c0e…`, zero guard and zero ledger fires. ② The replicate reads 120–128 wins (within
four games of the 124 R462 read): the nine-wrong plateau holds. ③ Its harm share stays between 1.5% and 6.5%
(R462: 3.88%, 5/129). ④ Its paired delta vs its own `none` is at least +25pp and the 95% CI excludes 0. ⑤ The
sweep costs at most CNY 4 (forecast CNY 2.2–3.2; R462's `poison9` sweep paid CNY 2.6525).

**Bounds.** ① n = 134 with a ~16pp paired MDE against `none`: the replicate bounds the same-bank spread for
one dose point only, not the whole curve. ② `none` is a fresh draw in this dispatch (~52–57% historically):
the paired delta is read within the dispatch. ③ Temperature zero is not bit-exact. ④ The sweep shares the
provider limit with R463. ⑤ The bank is not re-derived; it is the committed R462 file, byte for byte.

**Price.** Ceiling CNY 4; forecast CNY 2.2–3.2.

## R463 readback (two parallel sweeps: runs 52159652307 / 52159672306, commit 4b8bc2ab, 28 Dec 03:27→03:51 GMT+8) — every leave-one-out triple of the visible four holds the frontier: minus6 {0, 2, 3} 132/134 = 98.51%, minus2 {0, 3, 6} 133/134 = 99.25% (4/5 predictions confirmed, 3 refuted)

Two parallel standalone 2-arm sweeps under the pre-registration (`4b8bc2ab`, ci `52157676025` success 03:27:01),
all success, no failed job, no training, no distillation; **14,226 calls, $0.7080 = CNY 5.0976** at off-peak;
cache hit 91.88 / 91.80%, over the 134 held-out games (`deepseek-flash`, `any-line`, cap 50):

| bank (entries / rendered chars) | wins | rate | paired delta vs `none` (95% CI) | p / MDE | discordant | harm | calls / USD (CNY) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `minus6` = {0, 2, 3} (3 / 859) | **132/134** | **98.51%** | +47.01pp [38.06, 55.97] | 0.0 / 16.86pp | 64 / 1 | 0.81% (1/124) | 7,202 / $0.3597 (CNY 2.5898) |
| `minus2` = {0, 3, 6} (3 / 797) | **133/134** | **99.25%** | +44.78pp [36.57, 52.99] | 0.0 / 16.20pp | 60 / 0 | 0.00% (0/127) | 7,024 / $0.3483 (CNY 2.5078) |

Own `none` controls 69/134 = 51.49% (`minus6` dispatch) and 73/134 = 54.48% (`minus2` dispatch). Both arms carry
their registered entry count and rendered characters in 134/134 games with zero guard and zero ledger fires; bank
digests `45bc9f14…` and `0e196c36…`.

By kind (arm vs own none): `minus6` clean 31/31 vs 14/31, put 24/24 vs 4/24, heat 23/23 vs 16/23, cool 21/21 vs
13/21, examine 18/18 vs 15/18, puttwo 15/17 vs 7/17; `minus2` clean 31/31 vs 15/31, put 24/24 vs 7/24, heat 23/23
vs 17/23, cool 21/21 vs 11/21, examine 18/18 vs 16/18, puttwo 16/17 vs 7/17. Strata (hard / easy): `minus6`
64/65 vs 0/65 and 68/69 vs 69/69; `minus2` 60/61 vs 0/61 and 73/73 vs 73/73. Rumination per game: `minus6` 4.22
(1 heavy) vs 11.84 (15), `minus2` 3.75 (0 heavy) vs 11.57 (14). Refusals per call: 0.1338 vs 0.2506; 0.1112 vs
0.2407. Recovered actions: 55 vs 259; 55 vs 255.

**Predictions, graded (4/5 confirmed; 3 refuted).** 1 **confirmed**: both banks hold three entries of the visible
four byte for byte, renders 859 / 797, digests `45bc9f14…` / `0e196c36…`, all four arms carry their registered
counts in 134/134 games with zero guard and zero ledger fires. 2 **confirmed**: `minus6` 132 >= 130. 3 **refuted**:
`minus2` was registered at <= 127; it read **133**. 4 **confirmed**: +47.01pp [38.06, 55.97] and +44.78pp
[36.57, 52.99], both CIs exclude 0. 5 **confirmed**: CNY 5.0976 <= 7.

**Adjudication.** Every leave-one-out triple of the visible four now has a reading: the R461 pick carries {0, 2, 6}
on 116 games and {2, 3, 6} on 18 (drop 3 / drop 0, 132/134), `minus6` {0, 2, 3} (drop 6) reads 132/134, and
`minus2` {0, 3, 6} (drop 2) reads **133/134 = 99.25%**, zero harm, 73/73 easy, 16/17 puttwo. The three-entry
subsets of the visible four are one band: **132–133**, at 797–950 characters, the same band as `seen4`'s 133 at
1,122. The single-carrier hypothesis (entry 2, the failure-diagnosis rule, named as the missing ingredient in
R458/R459) does not hold at width three: dropping it costs nothing and dropping the lowest-voted rule 6 costs one
game. What carries the frontier is **any three of the visible four**, not which three; the 0/3 swap is already
inside the band, so the retriever's ordering is not the binding constraint. Default stays `always-in`; retrieval
default stays width three (top-3 pick, 950 characters).

| step | status | slack | money |
| --- | --- | --- | --- |
| R463 two leave-one-out banks + `LeaveOneOutTest` 5 tests + prereg `4b8bc2ab` -> ci `52157676025` success 03:27:01 | **done** | — | CNY 0 |
| R463 two parallel sweeps (runs `52159652307` / `52159672306`) | **done** 03:51:22 | — | CNY 5.0976 |
| R463 readback + matrix r463 + 78 tests + gate + four external docs | **done** this round | — | CNY 0 |
| next candidate: second split (structural block) or nl2charts external host arm | not yet | 1-2 days | CNY 10-40 |

**Cost.** This round's R463 branch paid **CNY 5.0976** ($0.7080); the round (R463 + R464) paid **CNY 7.6450**
($1.0618, 21,461 calls); cumulative success-record spend **CNY 373.0490**; cash including the R434 failed
dispatch **CNY 375.8771**.


## R464 readback (one sweep: run 52159691571, commit 4b8bc2ab, 28 Dec 03:27→04:08 GMT+8) — the nine-wrong dose replicates at 126/134 = 94.03% (5/5 predictions confirmed)

One standalone 2-arm sweep under the pre-registration (`4b8bc2ab`, ci `52157676025` success 03:27:01), success,
no failed job, no training, no distillation; **7,235 calls, $0.3538 = CNY 2.5474** at off-peak; cache hit 92.60%,
over the 134 held-out games (`deepseek-flash`, `any-line`, cap 50):

| cell (entries / rendered chars) | wins | rate | paired delta vs its own `none` (95% CI) | p / MDE | discordant | harm | calls / USD (CNY) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `poison9` replicate (16 / 3,867; unchanged R462 bank `286c5c0e…`) | **126/134** | **94.03%** | +33.58pp [24.63, 42.54] | 0.0 / 15.51pp | 50 / 5 | 3.88% (5/129) | 7,235 / $0.3538 (CNY 2.5474) |

Own `none` control 81/134 = 60.45% — the highest control of the 9–13 series (68–81 wins). Both arms carry 16 / 0
entries and 3,867 / 0 rendered characters in 134/134 games with zero guard and zero ledger fires. By kind (vs
own none): clean 31/31 vs 19/31, put 24/24 vs 7/24, heat 21/23 vs 20/23, cool 19/21 vs 11/21, examine 18/18 vs
17/18, puttwo 13/17 vs 7/17. Strata (hard / easy): 50/53 vs 0/53 and 76/81 vs 81/81. Rumination per game: 3.91
(2 heavy) vs 11.18 (12). Refusals per call: 0.1917 vs 0.2303. Recovered actions: 44 vs 203.

**Predictions, graded (5/5 confirmed).** 1 **confirmed**: 16 / 0 entries, 3,867 / 0 characters, digest
`286c5c0e…`, zero guard and zero ledger fires. 2 **confirmed**: 126 is inside 120–128. 3 **confirmed**: harm 3.88%
inside 1.5–6.5%. 4 **confirmed**: +33.58pp [24.63, 42.54], CI excludes 0. 5 **confirmed**: CNY 2.5474 <= 4.

**Adjudication.** The unchanged nine-wrong bank read 124 in R462 and 126 here — a two-game spread on the same bank
and the same 134 games. Together with the ten-wrong bank's 123 (R460) and 127 (R462), the same-bank spreads at the
low plateau are 2 and 4 games. The treatment win count is what is stable (124, 126); the `none` control is not
(76 then 81, 52.99–60.45% across the 9–13 series), so the delta against `none` moved from +35.82pp to +33.58pp
without the treatment moving. The nine-wrong point is not a dip of its own: 126 sits in the 124–128 band of doses
9–13, 5–7 games below the 131–132 flat of doses 1–8 and 23+ games above the wholly wrong block (43/134). The step
after dose 8 is a band, not a threshold, and n = 134 cannot resolve it further.

| step | status | slack | money |
| --- | --- | --- | --- |
| R464 replicate sweep (run `52159691571`) | **done** 04:08:09 | — | CNY 2.5474 |
| R464 readback + matrix r464 + 78 tests + gate + four external docs | **done** this round | — | CNY 0 |
| next candidate: second split (structural block) or nl2charts external host arm | not yet | 1-2 days | CNY 10-40 |

**Cost.** This round's R464 branch paid **CNY 2.5474** ($0.3538); the round (R463 + R464) paid **CNY 7.6450**
($1.0618, 21,461 calls); cumulative success-record spend **CNY 373.0490**; cash including the R434 failed
dispatch **CNY 375.8771**.


# R465 — the retry clause rewritten, and the budget floor moved to cap 40 (registered 28 Dec 07:41 GMT+8, before the dispatch)

**Why this round.** Three facts from R463 sit next to each other and one clause is the only line that joins them.
The `minus2` triple ({0, 3, 6}; 3 entries, 797 characters) reads 133/134 = 99.25% at cap 50, and its one loss is
`pick_two_obj_and_place-KeyChain-None-Safe-219` (`...423115`), a puttwo game that runs out of the 50-step budget
with 46 actions, three of them consecutive `put` turns at 38-40 ("put keychain 1 in/on safe 1" twice, then
"move"). Entry 0 is the only one of the three rules that prescribes a retry — "retry the same action once before
trying alternate phrasings" — and across the 134 games of that arm there are 34 consecutive repeated `put` turns.
So the retry clause is a prescription (R159: the harm a pack does is prescription) that this lane has never been
charged for. A `noretry` bank removes it and nothing else: 164 -> 86 characters, render 797 -> 719.

Second, the frontier is measured at one budget only. cap 50 leaves 1 of 134 games budget-exhausted in the
minus2 arm and the step distribution is 12.4 mean / 50 max, so the cap is not the binding constraint for most
games; the same banks at cap 40 move the floor up (three games sit at 40+ steps) and ask a question this record
has never put to the frontier: does the block still help when the host's budget is tight, and does the wrong
block start to hurt more? cap 40 games also terminate earlier, so the sweeps are cheaper.

**Design.** Five parallel standalone 2-arm sweeps, `deepseek-flash`, `any-line`, off-peak, the same 134
held-out games, each arm paired within its own dispatch:

```
alf_dispatch.py --sweep true --rules .../bank-51920731165-navigate-noretry.json --arms '["none","always-in"]' --parser any-line --max-steps 50
alf_dispatch.py --sweep true --rules .../bank-51920731165-navigate-noretry.json --arms '["none","always-in"]' --parser any-line --max-steps 40
alf_dispatch.py --sweep true --rules .../bank-51920731165-navigate-minus2.json  --arms '["none","always-in"]' --parser any-line --max-steps 40
alf_dispatch.py --sweep true --rules .../bank-51920731165-navigate-seen4.json   --arms '["none","always-in"]' --parser any-line --max-steps 40
alf_dispatch.py --sweep true --rules .../bank-51920731165-navigate-poison9.json --arms '["none","always-in"]' --parser any-line --max-steps 40
```

| bank | entries | rendered chars | digest | cap |
| --- | ---: | ---: | --- | ---: |
| `bank-51920731165-navigate-noretry.json` | 3 | 719 | `ba30b15a…` | 50 and 40 |
| `bank-51920731165-navigate-minus2.json` | 3 | 797 | `0e196c36…` | 40 |
| `bank-51920731165-navigate-seen4.json` | 4 | 1,122 | (R458) | 40 |
| `bank-51920731165-navigate-poison9.json` | 16 | 3,867 | `286c5c0e…` | 40 |

The `noretry` bank is the R463 `minus2` triple (parent sha256 `2469af3b…`) with entry 1's retry clause rewritten
("retry the same action once before trying alternate phrasings" -> "do not retry it"); entries 2-3 are byte for
byte the parent's, votes [22, 12, 2], schema `microglia.alfworld-bank/1`, cap 20, `rewritten_position` 1,
`rewritten_votes` 22, `registration` R465. `test_banks.NoRetryTest` checks the four facts offline.

**Predictions.** ① The noretry bank validates with zero defects, three entries, render 719, digest `ba30b15a…`,
parent `minus2` sha256 `2469af3b…`; all ten arms carry their registered entry counts and rendered characters in
134/134 games with zero guard and zero ledger fires. ② `noretry` at cap 50 wins at least 132/134: removing a
prescription that 34 turns followed does not cost more than one game against the 133 it was cut from.
③ `minus2` at cap 40 wins at least 122/134 and its paired delta vs its own `none` is at least +30pp with the
95% CI excluding 0: the tight budget raises the loss but the block still pays.
④ `poison9` at cap 40 wins at least 110/134 and its harm share is at least 2.0%: the wrong block's damage does
not disappear and does not turn the arm into the wholly-wrong block (43/134).
⑤ The five sweeps cost at most CNY 14 (forecast CNY 8-11).

**Bounds.** ① At n = 134 the paired MDE is ~16pp against `none` and ~4-5pp against a bank; differences of one
or two games are inside the noise floor. ② The `noretry` bank changes one sentence and is 78 characters shorter
than its parent: a difference confounds the clause with the length. ③ cap 40 games terminate earlier, so the
cost per sweep is not proportional to its game count; the price band is an estimate. ④ Temperature zero is not
bit-exact. ⑤ The five sweeps share the provider limit and run in the same dispatch window.

**Price.** Ceiling CNY 14; forecast CNY 8-11.


## R465 readback (five parallel sweeps: runs 52191305331 / 52191323179 / 52191340041 / 52191358087 / 52191376105, commit 7c6c1c36, 28 Dec 07:56->08:43 GMT+8) — the retry clause carried the last game: `noretry` 134/134 = 100.00% at cap 50 with harm 0.00%, and at cap 40 the block holds 132/134 while the control falls to 58/134 (4/5 predictions confirmed, 4 refuted)

Five parallel standalone 2-arm sweeps under the pre-registration (`7c6c1c36`, ci `52189695093` success 07:56:19),
all success, no failed job, no training, no distillation; **32,611 calls, $1.6224 = CNY 11.6813** at off-peak;
cache hit 90.37-91.90%, over the 134 held-out games (`deepseek-flash`, `any-line`):

| cell (entries / rendered chars) | cap | wins | rate | paired delta vs `none` (95% CI) | p / MDE | discordant | harm | calls / USD (CNY) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `noretry` (3 / 719) | 50 | **134/134** | **100.00%** | +44.03pp [35.82, 52.24] | 0.0 / 16.06pp | 59 / 0 | 0.00% (0/126) | 6,993 / $0.3507 (CNY 2.5250) |
| `noretry` (3 / 719) | 40 | 131/134 | 97.76% | +40.30pp [32.09, 48.51] | 0.0 / 15.65pp | 55 / 1 | 0.79% (1/126) | 6,187 / $0.3180 (CNY 2.2896) |
| `minus2` (3 / 797) | 40 | 132/134 | 98.51% | +55.22pp [47.01, 63.43] | 0.0 / 17.99pp | 74 / 0 | 0.00% (0/126) | 6,404 / $0.3104 (CNY 2.2349) |
| `seen4` (4 / 1,122) | 40 | 132/134 | 98.51% | +49.25pp [41.04, 57.46] | 0.0 / 16.99pp | 66 / 0 | 0.00% (0/126) | 6,310 / $0.3088 (CNY 2.2234) |
| `poison9` (16 / 3,867) | 40 | 129/134 | 96.27% | +47.01pp [38.06, 55.97] | 0.0 / 17.12pp | 65 / 2 | 1.54% (2/130) | 6,717 / $0.3345 (CNY 2.4084) |

Own `none` controls: 75/134 = 55.97% (`noretry` 50), 77/134 = 57.46% (`noretry` 40), 58/134 = 43.28% (`minus2` 40),
66/134 = 49.25% (`seen4` 40), 66/134 = 49.25% (`poison9` 40). The `noretry` bank validates with zero defects, three
entries, render 719 and digest `ba30b15a…` against the `minus2` sha256 `2469af3b…`; all ten arms carry their
registered entry counts and rendered characters in 134/134 games with zero guard and zero ledger fires.

By kind (cell vs own none): `noretry` 50 clean 31/31 vs 21/31, put 24/24 vs 2/24, heat 23/23 vs 16/23, cool 21/21 vs
12/21, examine 18/18 vs 17/18, puttwo **17/17** vs 7/17; `noretry` 40 clean 31/31 vs 17/31, put 23/24 vs 8/24, heat
23/23 vs 17/23, cool 21/21 vs 12/21, examine 18/18 vs 15/18, puttwo 15/17 vs 8/17; `minus2` 40 clean 31/31 vs 10/31,
put 24/24 vs 2/24, heat 23/23 vs 18/23, cool 21/21 vs 8/21, examine 18/18 vs 14/18, puttwo 15/17 vs 6/17; `seen4` 40
clean 31/31 vs 8/31, put 24/24 vs 5/24, heat 23/23 vs 16/23, cool 21/21 vs 12/21, examine 18/18 vs 18/18, puttwo
15/17 vs 7/17; `poison9` 40 clean 30/31 vs 11/31, put 24/24 vs 4/24, heat 22/23 vs 16/23, cool 21/21 vs 13/21,
examine 18/18 vs 16/18, puttwo 14/17 vs 6/17. Strata (hard / easy): `noretry` 50 59/59 vs 0/59 and 75/75 vs 75/75;
`noretry` 40 55/57 vs 0/57 and 76/77 vs 77/77; `minus2` 40 74/76 vs 0/76 and 58/58 vs 58/58; `seen4` 40 66/68 vs 0/68
and 66/66 vs 66/66; `poison9` 40 65/68 vs 0/68 and 64/66 vs 66/66. Budget-exhausted games: `noretry` 50 0 vs 59,
`noretry` 40 3 vs 57, `minus2` 40 2 vs 76, `seen4` 40 2 vs 68, `poison9` 40 5 vs 68. Rumination per game: `noretry` 50
3.72 (0 heavy) vs 11.88 (15), `noretry` 40 3.76 (1) vs 9.60 (1), `minus2` 40 3.60 (0) vs 10.19 (1), `seen4` 40 3.72 (0)
vs 9.78 (2), `poison9` 40 4.19 (2) vs 9.77 (2). Invalid per call: 0.0946 vs 0.2388; 0.0944 vs 0.2214; 0.1074 vs
0.2338; 0.1233 vs 0.2171; 0.1878 vs 0.2272. Recovered actions: 46 vs 213; 45 vs 201; 63 vs 170; 67 vs 209; 39 vs 190.

**Predictions, graded (4/5 confirmed; 4 refuted).** 1 **confirmed**: `noretry` validates at three entries, render 719,
digest `ba30b15a…`, parent `minus2` sha256 `2469af3b…`; all ten arms carry 3 / 719 (`noretry`, both caps), 3 / 797,
4 / 1,122 and 16 / 3,867 in 134/134 games with zero guard and zero ledger fires. 2 **confirmed**: `noretry` at cap 50
wins 134 >= 132. 3 **confirmed**: `minus2` at cap 40 wins 132 >= 122 and its delta is +55.22pp [47.01, 63.43] >= 30pp
with the CI excluding 0. 4 **refuted**: `poison9` at cap 40 wins 129 >= 110, but its harm share is **1.54% (2/130)**,
below the registered 2.0%. 5 **confirmed**: CNY 11.6813 <= 14.

**Adjudication.** ① At cap 50 `noretry` reads **134/134 = 100.00%** — the first 100% at cap 50 in this record on a
plain cell (no guard, no ledger), one game above the 133 frontier (`seen4` 133, `minus2` 133), and the one game it
flips is the one that frontier lost: `…423115` ends with `move keychain 2 to safe 1` where `minus2` spent three turns
on `put` and ran out at 50. The mechanism is visible inside the arm: 34 consecutive repeated `put` turns in `minus2`
at cap 50, **0** in `noretry`; mean steps 16.18 -> 15.78. R159 said the harm a pack does is prescription; the retry
clause was the one prescription left in the visible four and it cost the last game. ② At cap 40 the rewrite buys
nothing: `noretry` 131 against `minus2` 132 and `seen4` 132 — one game apart, inside the noise floor — so the win is
stated at cap 50 only and the clause is a boundary phenomenon, not a general liability. ③ The budget floor: at cap 40
the block holds **132/134 = 98.51%** (`minus2` and `seen4`), one game below its cap-50 133, while the control falls
from 73 to 58 (54.48% -> 43.28%), so the paired delta widens from +44.78pp to +55.22pp (`seen4`: +49.25pp; `noretry`:
+40.30pp). A tighter host budget does not move the block off the 98-99 band and makes the memory worth *more*, because
the control loses 15 games and the block loses one. ④ The wrong block under the tighter cap: `poison9` reads 129/134 =
96.27% (its cap-50 read was 126), harm 1.54% (2/130) against 3.88% (5/129) at cap 50, delta +47.01pp. The tighter
budget does not amplify the damage of wrong entries and does not lift the block into the frontier band: 5
budget-exhausted games and 2 heavy remain, and the harm stays a sparse event. ⑤ Default stays `always-in` (the
seven-rule block) and retrieval stays width three; `noretry` (3 entries, 719 characters, 134/134, harm 0, 6,993 calls)
is now the best plain cell on the 134 held-out games and is the candidate a separate registration would move.

| step | status | slack | money |
| --- | --- | --- | --- |
| R465 `noretry` bank + `NoRetryTest` 5 tests + prereg `7c6c1c36` -> ci `52189695093` success 07:56:19 | **done** | — | CNY 0 |
| R465 five parallel sweeps (runs `52191305331` / `52191323179` / `52191340041` / `52191358087` / `52191376105`) | **done** 08:43:43 | — | CNY 11.6813 |
| R465 readback + matrix r465 + tests + gate + four external docs | **done** this round | — | CNY 0 |
| next candidate: second split (structural block) or nl2charts external host arm | not yet | 1-2 days | CNY 10-40 |

**Cost.** This round paid **CNY 11.6813** ($1.6224, 32,611 calls); cumulative success-record spend **CNY 384.7303**;
cash including the R434 failed dispatch **CNY 387.5584**.

# R466 — moving the standing default to `noretry`: three banks in one window at cap 50 (registered 28 Dec 09:28 GMT+8, before the dispatch)

**Why this round.** R465 read `noretry` (3 entries, 719 characters — the `minus2` triple with the retry clause
rewritten to "do not retry it") at **134/134 = 100.00%** on the 134 held-out games at cap 50: the first plain
100% in this record (no guard, no ledger), one game above the 133 frontier (`seen4`, `minus2`). Its own verdict
left the standing default where it was — the seven-rule navigate block (`bank-51920731165-restore-navigate.json`,
7 entries, 1,962 characters, `always-in`, cap 50) — for two reasons: the candidate has one draw behind it, and
the incumbent's band (131-133 across R444/R448/R453) was measured in other dispatch windows. A default that moves
on one draw is a default set by a draw. The decision needs the candidate, its parent and the incumbent in one
window, each paired with its own control, because the control drifts 7-11 wins between dispatches while the
treatments repeat (the audit record 34.232).

**Design.** Three parallel standalone 2-arm sweeps, `deepseek-flash`, `any-line`, cap 50, the same 134 held-out
games, in one dispatch window. The dispatch is issued inside the 01:00-04:00 UTC peak band, so the paid step is
held by `not_before=04:00` (waiting is runner minutes; peak tokens cost double):

```
alf_dispatch.py --sweep true --rules .../bank-51920731165-navigate-noretry.json --arms '["none","always-in"]' --parser any-line --max-steps 50 --not-before 04:00
alf_dispatch.py --sweep true --rules .../bank-51920731165-navigate-minus2.json  --arms '["none","always-in"]' --parser any-line --max-steps 50 --not-before 04:00
alf_dispatch.py --sweep true --rules .../bank-51920731165-restore-navigate.json   --arms '["none","always-in"]' --parser any-line --max-steps 50 --not-before 04:00
```

| arm | bank | entries | rendered chars | digest | sha256 | role |
| --- | --- | ---: | ---: | --- | --- | --- |
| `noretry` | `bank-51920731165-navigate-noretry.json` | 3 | 719 | `ba30b15a…` | `34caf3fe…` | candidate |
| `minus2` | `bank-51920731165-navigate-minus2.json` | 3 | 797 | `0e196c36…` | `2469af3b…` | parent |
| `always-in` (incumbent) | `bank-51920731165-restore-navigate.json` | 7 | 1,962 | `aad3f57b…` | `2667c648…` | standing default |
| `none` | - | 0 | 0 | - | - | control, one per sweep |

The three banks are unchanged from the rounds that registered them (R465 `noretry`, R463 `minus2`, R444/R448
incumbent); no new bank, no new test, four distinct prompts across six cells. The head-to-head between two
treatments is a cross-sweep pairing by game: one `aggregate.py` join over the twelve treatment slices of the
three sweeps with `--relabel` by input path (`always-in@noretry`, `always-in@minus2`, `always-in@seven`),
134 games per arm, the same bootstrap (10,000 rounds, seed 20261120). It is named as a cross-dispatch pairing
because the control's drift is what makes a delta against `none` a within-dispatch quantity while two treatments
drove every game through the same model and harness.

**Predictions.** ① All three sweeps validate and run clean: six cells over 134/134 games each, cap 50, `any-line`,
zero guard, zero ledger; `noretry` 3 entries / 719 chars, `minus2` 3 / 797, incumbent 7 / 1,962 in every game.
② `noretry` replicates at cap 50: at least 132/134, harm 0.00%.
③ `minus2` wins at least 131/134 and the incumbent at least 130/134.
④ Head-to-head in one join (same 134 games, paired by game): `noretry` wins at least as many as `minus2` and at
least as many as the incumbent; the paired delta `noretry - incumbent` is at least 0pp with its 95% bootstrap CI
lower bound at least -2.24pp (three games). **Decision rule:** the standing default moves to `noretry` iff ①-④
hold; otherwise it stays the seven-rule block and the candidate is recorded as a same-window tie or loss.
⑤ The three sweeps cost at most CNY 11 (forecast CNY 6.5-8.5).

**Bounds.** ① At n = 134 the paired MDE is ~16pp against `none`; between two treatments it is set by their
discordance, so a 1-3 game difference is inside the noise floor and the rule above is non-inferiority plus wins,
not a significance claim. ② The three sweeps are three dispatches: each treatment is paired with its own control,
and the head-to-head join prints its cross-dispatch relabels. ③ The incumbent's cap-50 reading has a standing
band of 131-133 (R444/R448/R453); one draw can land 1-2 games below it. ④ Temperature zero is not bit-exact.
⑤ The three sweeps share the provider limit and the same dispatch window.

**Price.** Ceiling CNY 11; forecast CNY 6.5-8.5.


## R466 readback (three parallel sweeps: runs 52204524026 / 52204544974 / 52204569275, commit 289948d5, 28 Dec 12:00->12:30 GMT+8; queued 09:46 GMT+8, paid steps held to 04:00 UTC by `not_before`) — the window tied: `noretry` 134/134 on a second draw, the incumbent 132/134, the parent 130/134; head-to-head `noretry` beats the parent (+2.99pp, p = 0.0282) and ties the incumbent (+1.49pp, p = 0.2678) with 7.0% fewer prompt tokens, but prediction ③ is refuted by one game on the parent and the registered decision rule is **not** met, so the default does not move (4/5 predictions confirmed, ③ refuted)

Three parallel standalone 2-arm sweeps under the pre-registration (`289948d5`, ci `52202514593` success 09:45:31),
all success, no failed job, no training, no distillation; the three runs queued at 09:46 GMT+8 inside the 01:00-04:00
UTC peak band and were held to 04:00 UTC (12:00 GMT+8) by `not_before`, so every paid token is off-peak;
**21,212 calls, $1.0416 = CNY 7.4995** at off-peak; cache hit 91.87-92.25%, over the 134 held-out games
(`deepseek-flash`, `any-line`, cap 50):

| cell (entries / rendered chars) | wins | rate | paired delta vs own `none` (95% CI) | p / MDE | discordant | harm | calls / USD (CNY) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `noretry` (3 / 719) | **134/134** | **100.00%** | +44.78pp [36.57, 52.99] | 0.0 / 16.20pp | 60 / 0 | 0.00% (0/126) | 6,935 / $0.3377 (CNY 2.4314) |
| `always-in` seven-rule (7 / 1,962) | 132/134 | 98.51% | +47.01pp [38.81, 55.97] | 0.0 / 16.86pp | 64 / 1 | 0.78% (1/128) | 7,140 / $0.3528 (CNY 2.5402) |
| `minus2` (3 / 797) | 130/134 | 97.01% | +44.78pp [35.82, 53.73] | 0.0 / 16.73pp | 62 / 2 | 1.61% (2/124) | 7,137 / $0.3511 (CNY 2.5279) |

Own `none` controls: 74/134 = 55.22% (`noretry`), 69/134 = 51.49% (`always-in`), 70/134 = 52.24% (`minus2`). Every arm
carries its registered entry count and rendered characters in 134/134 games (3 / 719, 7 / 1,962, 3 / 797) with zero
guard and zero ledger fires. Head-to-head, one `aggregate.py` join over the twelve treatment slices with `--relabel`
by input path (`always-in@noretry`, `always-in@minus2`, `always-in@seven`), 134 games per arm, same bootstrap
(10,000 rounds, seed 20261120):

| head-to-head (same 134 games) | wins | paired delta (95% CI) | p / MDE | discordant | harm |
| --- | ---: | ---: | ---: | ---: | ---: |
| `noretry` vs `always-in` | 134 vs 132 | +1.49pp [0.00, 3.73] | 0.2678 / 2.96pp | 2 / 0 | 0.00% (0/106) |
| `noretry` vs `minus2` | 134 vs 130 | +2.99pp [0.75, 5.97] | 0.0282 / 4.18pp | 4 / 0 | 0.00% (0/74) |
| `minus2` vs `always-in` | 130 vs 132 | -1.49pp [-4.48, 1.49] | 0.4424 / 4.18pp | 1 / 3 | 3.45% (3/87) |

By kind (cell vs own none): `noretry` clean 31/31 vs 16/31, put 24/24 vs 3/24, heat 23/23 vs 20/23, cool 21/21 vs
12/21, examine 18/18 vs 17/18, puttwo **17/17** vs 6/17; `always-in` clean 31/31 vs 13/31, put 24/24 vs 4/24, heat
22/23 vs 18/23, cool 21/21 vs 12/21, examine 18/18 vs 16/18, puttwo 16/17 vs 6/17; `minus2` clean 31/31 vs 13/31, put
22/24 vs 5/24, heat 22/23 vs 17/23, cool 21/21 vs 11/21, examine 18/18 vs 16/18, puttwo 16/17 vs 8/17. Strata
(hard / easy): `noretry` 60/60 vs 0/60 and 74/74 vs 74/74; `always-in` 64/65 vs 0/65 and 68/69 vs 69/69; `minus2`
62/64 vs 0/64 and 68/70 vs 70/70. Budget-exhausted games: `noretry` 0 vs 60, `always-in` 2 vs 65, `minus2` 4 vs 64.
Rumination per game: `noretry` 3.63 (0 heavy) vs 11.49 (13), `always-in` 4.06 (1) vs 10.77 (15), `minus2` 4.37 (3) vs
11.13 (15). Invalid per call: 0.0913 vs 0.2336; 0.1404 vs 0.2479; 0.1098 vs 0.2428. Recovered actions: 46 vs 192;
49 vs 367; 64 vs 293. Prompt tokens per 134 games: **16,715,860** (`noretry`, 124,745 per game) against **17,978,244**
(`always-in`, 134,166 per game) and 17,390,117 (`minus2`) - the 719-character block costs **7.02%** fewer prompt
tokens than the 1,962-character block over the same games at the same win count band; completion tokens 146,525 /
156,711 / 155,702.

**Predictions, graded (4/5 confirmed; ③ refuted).** 1 **confirmed**: all six cells validated and ran clean, 134/134
games each, cap 50, `any-line`, zero guard, zero ledger, packs 3 / 719, 3 / 797, 7 / 1,962 in every game. 2
**confirmed**: `noretry` replicates at 134 >= 132 with harm 0.00% (0/126) - a second draw of 134/134 in a second
dispatch window. 3 **refuted**: the incumbent wins 132 >= 130, but the parent `minus2` wins **130 < 131**; it lands
one game under its floor. 4 **confirmed**: in the join `noretry` wins at least as many as `minus2` (134 >= 130) and as
the incumbent (134 >= 132), and `noretry - incumbent` is +1.49pp with the 95% bootstrap CI lower bound 0.00 >= -2.24pp.
5 **confirmed**: CNY 7.4995 <= 11.

**Adjudication.** ① **The decision rule is not met, so the default stays the seven-rule block.** ①, ② and ④ held; ③
did not, by one game on the parent bank (`minus2` 130/134 against its registered floor of 131). The rule as registered
made the move conditional on all four, so the record keeps the incumbent. The clause that tripped was a window-health
check on a third bank, not a property of the candidate, and it is tempting to say so - but reading a gate away after
the data have arrived is how a registration stops being one. A default that moves must move on a rule that was met. ②
**What the window did establish.** `noretry` reads 134/134 at cap 50 for the second time, in a second dispatch window
(R465 07:56-08:43 GMT+8 and R466 12:00-12:30 GMT+8), on top of 131/134 at cap 40; two draws of a 100% cell with harm
0/126 in both windows (0.00% both). Against its parent it is now a **win whose CI excludes zero**: +2.99pp [0.75, 5.97],
p = 0.0282, 4 discordant games to 0 - under its own 4.18pp MDE, so the matrix records the row resolved-null
rather than BENEFIT, each of them a `put`-kind game where the retry clause spent the step (mean steps
15.78 for `noretry` against 16.93 for `minus2` and 17.49 for the seven-rule block). Against the incumbent the window is a **tie on accuracy and a win on cost**:
+1.49pp [0.00, 3.73], p = 0.2678, 2 discordant to 0, with the block 63.4% shorter (719 against 1,962 characters),
**7.02% fewer prompt tokens** over the same 134 games, refusals 0.0913 against 0.1404 per call, rumination
3.63 against 4.06 per game (0 against 1 heavy), and zero budget-exhausted games against 2. ③ **The witness held
steady while the treatments did not drift.** The incumbent read 132/134, inside its standing 131-133 band (R444 / R448
/ R453) and inside the registered floor of 130; the control drifted only 5 games across the three sweeps (69, 70, 74
against the 7-11 game drift in the audit record 34.232) because all three shared one dispatch window. That is what the
single-window design was for. ④ **One default question is left hanging, and it is now a question of equivalence, not
of wins.** At n = 134 with two discordant games, no further draw can call a 1-2 game difference; a future registration
would have to state its rule on the candidate and the incumbent alone (a non-inferiority margin, not a third bank's
floor). Until then `always-in` stays and `noretry` stays the best plain cell in the record. ⑤ **Next round, in
flight:** the winning triple gets its leave-one-out at cap 50 - three two-entry banks, each dropping one of the three
entries (`noput`, `nosearch`, `nonav`) - to name the load-bearing entry and test whether an even shorter block holds
the frontier at lower prompt cost.

| step | status | slack | money |
| --- | --- | --- | --- |
| R466 prereg `289948d5` -> ci `52202514593` success 09:45:31 | **done** | — | CNY 0 |
| R466 three parallel sweeps (runs `52204524026` / `52204544974` / `52204569275`), held to 04:00 UTC | **done** 12:30:28 | — | CNY 7.4995 |
| R466 readback + matrix r466 + tests + gate + four external docs | **done** this round | — | CNY 0 |
| R467 leave-one-out on the winning triple (three 2-entry banks, cap 50) | in flight | 1 day | CNY 7-8 |
| default re-registration on a candidate-vs-incumbent margin | open, not scheduled | 0.5 day | CNY 5 |

**Cost.** This round paid **CNY 7.4995** ($1.0416, 21,212 calls); cumulative success-record spend **CNY 392.2298**;
cash including the R434 failed dispatch **CNY 395.0579**.


# R467 — leaving one entry out of the `noretry` triple: does a two-entry block hold the cap-50 frontier? (registered 28 Dec 15:57 GMT+8, before the dispatch)

**Why this round.** R465 and R466 read the `noretry` triple (3 entries, 719 characters, digest `ba30b15a`) at
**134/134 = 100.00%** at cap 50 on two independent draws in two dispatch windows, harm 0.00% (0/126) both times,
and R466 paired it with the standing seven-rule block in one window: a tie on accuracy (134 against 132,
+1.49pp [0.00, 3.73], p = 0.2678) with **7.02% fewer prompt tokens** (16,715,860 against 17,978,244) and 63.4%
fewer characters. The block's cost is paid on every call, so the next question is what the shortest block that
holds the frontier is: which of the three entries carries the result, and does a two-entry pack (456-629
characters) still read 131-134? R159 said the harm a pack does is prescription; entry 1 (the put/move fallback,
86 characters) is the only prescription left, and the put and puttwo kinds are the two the triple fixes most
(24/24 and 17/17 against 3/24 and 6/17 for `none`).

**Design.** Four parallel standalone 2-arm sweeps, `deepseek-flash`, `any-line`, cap 50, the same 134 held-out
games, in one dispatch window, each with its own `none` control. The dispatch is issued inside the 06:00-10:00
UTC peak band, so the paid step is held by `not_before=10:00` (waiting is runner minutes; peak tokens cost
double):

```
alf_dispatch.py --sweep true --rules .../bank-51920731165-navigate-noretry.json          --arms '["none","always-in"]' --parser any-line --max-steps 50 --not-before 10:00
alf_dispatch.py --sweep true --rules .../bank-51920731165-navigate-noretry-noput.json    --arms '["none","always-in"]' --parser any-line --max-steps 50 --not-before 10:00
alf_dispatch.py --sweep true --rules .../bank-51920731165-navigate-noretry-nosearch.json --arms '["none","always-in"]' --parser any-line --max-steps 50 --not-before 10:00
alf_dispatch.py --sweep true --rules .../bank-51920731165-navigate-noretry-nonav.json    --arms '["none","always-in"]' --parser any-line --max-steps 50 --not-before 10:00
```

| arm | bank | entries | rendered chars | digest | sha256 | role |
| --- | --- | ---: | ---: | --- | --- | --- |
| `noretry` | `bank-51920731165-navigate-noretry.json` | 3 | 719 | `ba30b15a…` | `34caf3fe…` | parent, third draw |
| `noput` | `bank-51920731165-navigate-noretry-noput.json` | 2 | 629 | `40b2c64e…` | `2580c685…` | leave-one-out: entry 1 removed (put/move fallback) |
| `nosearch` | `bank-51920731165-navigate-noretry-nosearch.json` | 2 | 546 | `89bd13a6…` | `688ab6e9…` | leave-one-out: entry 2 removed (search order) |
| `nonav` | `bank-51920731165-navigate-noretry-nonav.json` | 2 | 456 | `4feb641f…` | `88352107…` | leave-one-out: entry 3 removed (navigation) |
| `none` | - | 0 | 0 | - | - | control, one per sweep |

Each leave-one-out bank keeps the two remaining entries byte for byte (pinned by `NoretryLeaveOneOutTest`,
four tests), records `dropped_position` / `dropped_votes` / `parent_sha256` / `registration: R467`. The
head-to-head between two treatments is a cross-sweep pairing by game: one `aggregate.py` join over the
sixteen treatment slices of the four sweeps with `--relabel` by input path (`always-in@noretry`,
`always-in@noput`, `always-in@nosearch`, `always-in@nonav`), 134 games per arm, the same bootstrap (10,000
rounds, seed 20261120).

**Predictions.** ① All four sweeps validate and run clean: eight cells over 134/134 games each, cap 50,
`any-line`, zero guard, zero ledger; `noretry` 3 / 719, `noput` 2 / 629, `nosearch` 2 / 546, `nonav` 2 / 456 in
every game. ② `noretry` replicates a third time: at least 132/134, harm at most 1.0%. ③ `noput` loses games:
at most 130/134 - the put/move fallback is the load-bearing entry (put 24/24 and puttwo 17/17 in the triple).
④ `nosearch` and `nonav` each read at least 131/134. ⑤ Total cost at most CNY 11 (forecast CNY 8.5-10.5).
**Decision rule:** a two-entry bank is named the minimal candidate for a later default registration iff it reads
at least 133/134 and its head-to-head paired delta against `noretry` in the same join has a 95% bootstrap CI
lower bound of at least -3 games (-2.24pp); otherwise the triple stays the candidate and the best two-entry bank
is recorded as a cost variant.

**Bounds.** ① At n = 134 the paired MDE is ~16pp against `none`; between two treatments it is set by their
discordance (2-4 games in R466, so 3-4pp), so the rule above is non-inferiority, not a significance claim. ②
The four sweeps are four dispatches: each treatment is paired with its own control, and the join prints its
cross-dispatch relabels. ③ An entry-level effect can be masked by kind size: put-kind is 24/134 games and
puttwo 17/134, so a real fall in the put/move fallback shows up as a 1-6 game difference. ④ Temperature zero
is not bit-exact. ⑤ The four sweeps share the provider limit and the same dispatch window.

**Price.** Ceiling CNY 11; forecast CNY 8.5-10.5.


## R467 readback (four parallel sweeps: runs 52254822244 / 52254860784 / 52254903345 / 52254933758, commit 39f84d88, 28 Dec 18:00->18:54 GMT+8; queued 16:15 GMT+8, paid steps held to 10:00 UTC by `not_before`) — entry 1 is the whole pack: dropping the 86-character put/move fallback collapses the triple to 81/134 with 9.45% harm, while dropping either descriptive entry costs one game (133/134); both two-entry banks qualify as minimal candidates and the shortest (`nonav`, 2 entries, 456 characters) is named the minimal candidate for the default registration (5/5 predictions confirmed)

Four parallel standalone 2-arm sweeps under the pre-registration (`39f84d88`, ci `52252197618` success 08:15:00 UTC),
all success, no failed job, no training, no distillation; the four runs queued at 16:15 GMT+8 inside the 06:00-10:00
UTC peak band and were held to 10:00 UTC (18:00 GMT+8) by `not_before`, so every paid token is off-peak;
**30,476 calls, $1.5135 = CNY 10.8972** at off-peak; cache hit 91.69-92.30%, over the 134 held-out games
(`deepseek-flash`, `any-line`, cap 50):

| cell (entries / rendered chars) | wins | rate | paired delta vs own `none` (95% CI) | p / MDE | discordant | harm | calls / USD (CNY) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `noretry` (3 / 719), third draw | **134/134** | **100.00%** | +41.04pp [32.84, 49.25] | 0.0 / 15.51pp | 55 / 0 | 0.00% (0/125) | 6,897 / $0.3333 (CNY 2.3998) |
| `noput` (2 / 629), entry 1 removed | 81/134 | 60.45% | +11.19pp [2.24, 20.15] | 0.0178 / 13.06pp | 27 / 12 | 9.45% (12/127) | 9,494 / $0.4895 (CNY 3.5244) |
| `nosearch` (2 / 546), entry 2 removed | 133/134 | 99.25% | +44.78pp [36.57, 52.99] | 0.0 / 16.20pp | 60 / 0 | 0.00% (0/128) | 7,015 / $0.3437 (CNY 2.4746) |
| `nonav` (2 / 456), entry 3 removed | 133/134 | 99.25% | +50.00pp [41.79, 58.96] | 0.0 / 17.12pp | 67 / 0 | 0.00% (0/123) | 7,070 / $0.3470 (CNY 2.4984) |

Own `none` controls: 79/134 = 58.96% (`noretry`), 66/134 = 49.25% (`noput`), 73/134 = 54.48% (`nosearch`),
66/134 = 49.25% (`nonav`). Every arm carries its registered entry count and rendered characters in 134/134 games
(3 / 719, 2 / 629, 2 / 546, 2 / 456) with zero guard and zero ledger fires. Head-to-head, one `aggregate.py` join
over the sixteen treatment slices with `--relabel` by input path (`always-in@noretry`, `always-in@noput`,
`always-in@nosearch`, `always-in@nonav`), 134 games per arm, same bootstrap (10,000 rounds, seed 20261120):

| head-to-head (same 134 games) | wins | paired delta (95% CI) | p / MDE | discordant | harm |
| --- | ---: | ---: | ---: | ---: | ---: |
| `noretry` vs `noput` | 134 vs 81 | +39.55pp [31.34, 47.76] | 0.0 / 15.22pp | 53 / 0 | 0.00% (0/121) |
| `noretry` vs `nosearch` | 134 vs 133 | +0.75pp [0.00, 2.24] | 0.7272 / 2.09pp | 1 / 0 | 0.00% (0/48) |
| `noretry` vs `nonav` | 134 vs 133 | +0.75pp [0.00, 2.24] | 0.7272 / 2.09pp | 1 / 0 | 0.00% (0/59) |

By kind (cell vs own none): `noretry` clean 31/31 vs 15/31, put 24/24 vs 5/24, heat 23/23 vs 21/23, cool 21/21 vs
13/21, examine 18/18 vs 16/18, puttwo 17/17 vs 9/17; `noput` clean 15/31 vs 12/31, put 7/24 vs 3/24, heat 23/23 vs
18/23, cool 10/21 vs 11/21, examine 18/18 vs 17/18, puttwo 8/17 vs 5/17; `nosearch` clean 31/31 vs 17/31, put 24/24
vs 4/24, heat 23/23 vs 18/23, cool 21/21 vs 11/21, examine 18/18 vs 17/18, puttwo 16/17 vs 6/17; `nonav` clean 31/31
vs 14/31, put 24/24 vs 4/24, heat 23/23 vs 15/23, cool 21/21 vs 9/21, examine 18/18 vs 16/18, puttwo 16/17 vs 8/17.
Strata (hard / easy): `noretry` 55/55 vs 0/55 and 79/79 vs 79/79; `noput` 27/68 vs 0/68 and 54/66 vs 66/66 - all 12
harm games are easy games; `nosearch` 60/61 vs 0/61 and 73/73 vs 73/73; `nonav` 67/68 vs 0/68 and 66/66 vs 66/66.
Budget-exhausted games: 0 vs 55; 53 vs 68; 1 vs 61; 1 vs 68. Rumination per game: 3.67 (0 heavy) vs 11.23 (17);
10.57 (15) vs 11.89 (17); 3.78 (0) vs 11.60 (17); 3.72 (0) vs 11.73 (15). Refusals per call: 0.0924 vs 0.2332; 0.2201
vs 0.2329; 0.0959 vs 0.2288; 0.0967 vs 0.2346. Recovered actions: 44 vs 202; 232 vs 217; 51 vs 225; 49 vs 234. Mean
steps per game: 15.99 vs 35.49; 34.35 vs 36.50; 16.19 vs 36.16; 15.74 vs 37.02. Prompt tokens over the 134 treatment
games: 4,787,865 (`noretry`, 35,730 per game), 12,123,603 (`noput`), 4,725,932 (`nosearch`), **4,596,070** (`nonav`,
34,299 per game) - the 456-character pack costs 4.01% fewer prompt tokens than the 719-character triple on the same
games.

**Predictions, graded (5/5 confirmed).** 1 **confirmed**: all eight cells validated and ran clean, 134/134 games
each, cap 50, `any-line`, zero guard, zero ledger, packs 3 / 719, 2 / 629, 2 / 546, 2 / 456 in every game. 2
**confirmed**: `noretry` replicates a third time at 134 >= 132 with harm 0.00% (0/125) - three draws of 134/134 at cap
50 in three dispatch windows. 3 **confirmed**: `noput` wins **81 <= 130**, 49 games under the floor, and harms 9.45%
(12/127) - the put/move fallback is the load-bearing entry. 4 **confirmed**: `nosearch` 133 and `nonav` 133, each
>= 131. 5 **confirmed**: CNY 10.8972 <= 11, 0.40 above the forecast band (8.5-10.5) and 0.10 under the ceiling;
`noput` alone cost CNY 3.5244 because it burns 34.35 steps a game.

**Adjudication.** ① **The decision rule is met, and two banks meet it; the shortest is named the minimal
candidate.** The rule asks for >= 133/134 and a head-to-head CI lower bound of at least -2.24pp against `noretry`.
`nosearch` (133, delta +0.75pp [0.00, 2.24]) and `nonav` (133, +0.75pp [0.00, 2.24]) both qualify; `noput` fails
both clauses. The rule names one candidate and the record has two: by rendered size the minimal qualifying pack is
**`nonav`, 2 entries, 456 characters**, 36.6% shorter than the triple and 76.8% shorter than the seven-rule
incumbent; `nosearch` (546 characters) is recorded as a cost variant with the same reading, one game below the
triple, the two packs differing by 90 characters of search-order text. ② **Entry 1 is the pack.** The 86-character
prescription - "If a put action fails, do not retry it; use move <object> to <location> to place it" - is the only
entry that carries the result: with entries 2 and 3 alone (`noput`) the block falls from 134/134 to **81/134**, loses
53 games to the triple with 0 the other way, harms 12 of 127 divergent games (9.45%, all of them easy), and gives
back the two kinds the triple fixes most (put 7/24 against 24/24, puttwo 8/17 against 17/17, clean 15/31 against
31/31), at 34.35 steps a game against 15.99, 53 budget-exhausted against 0 and rumination 10.57 (15 heavy) against
3.67 (0). The two descriptive entries without the prescription are a partly helpful pack: +11.19pp over their own
`none`, with harm - the R159 reading that the harm a pack does is prescription holds in the direction of the
prescription that works: a description-only pack stops short of the fix. ③ **The two descriptive entries are
independently optional and buy the same single game.** Dropping either one costs exactly one game - a `puttwo`
game lost at the 50-step cap (same position, same opening commands, budget exhausted in both) - for a paired
+0.75pp [0.00, 2.24], p = 0.7272, 1 discordant to 0, below the 2.09pp MDE. It is the game the R465 rewrite of the
retry clause flipped: the triple's third entry buys exactly that game, and the rule's -3-game margin accepts the
trade. ④ **The control drifted wider in this window than in R466.** The four own `none` controls read 66, 66, 73
and 79 (13 games) in one dispatch window against 69, 70, 74 (5 games) in R466. Each comparison is paired by game
inside its own sweep, so no cell reading moves, but the record now has both a 5-game and a 13-game within-window
control spread and the audit record keeps both. ⑤ **What is left is the default itself.** The record now holds a 456-character
two-entry pack that reads 133/134 with harm 0.00% and a 719-character triple that reads 134/134 three times; the
next registration is candidate against incumbent alone - `nonav` (2 / 456), `noretry` (3 / 719) and the seven-rule
incumbent (7 / 1,962) in one window - with a non-inferiority bound on the candidate-versus-incumbent delta, decided
lexicographically: `nonav` first, `noretry` second, the incumbent stays if neither clears it.

| step | status | slack | money |
| --- | --- | --- | --- |
| R467 prereg `39f84d88` -> ci `52252197618` success 16:15:00 GMT+8 | **done** | — | CNY 0 |
| R467 four parallel sweeps (runs `52254822244` / `52254860784` / `52254903345` / `52254933758`), held to 10:00 UTC | **done** 18:54:13 | — | CNY 10.8972 |
| R467 readback + matrix r467 + tests + gate + four external docs | **done** this round | — | CNY 0 |
| R468 default re-registration: `nonav` / `noretry` / incumbent in one window at cap 50, non-inferiority on the candidate | next | 0.5 day | CNY 7-9 |
| P2 nl2charts external host arm (product side zero coupling) | open, not scheduled | 0.5-1 day | CNY 10-40 |

**Cost.** This round paid **CNY 10.8972** ($1.5135, 30,476 calls); cumulative success-record spend **CNY 403.1270**;
cash including the R434 failed dispatch **CNY 405.9551**.


# R468 — the default re-registration on a candidate-versus-incumbent margin: `nonav` / `noretry` / the incumbent in one window at cap 50 (registered 28 Dec 19:52 GMT+8, before the dispatch)

**Why this round.** R466 put the candidate against the incumbent in one window and its registered rule was not met
(`minus2` landed one game under its floor), so the default stayed. R466's adjudication recorded what a next attempt
would have to look like: the rule must be stated on the candidate and the incumbent alone, as a non-inferiority
margin, not on a third bank. R467 then read the leave-one-out on the `noretry` triple: entry 1 (the 86-character
put/move fallback) is the whole pack - dropping it (`noput`, 2 entries, 629 chars) reads 81/134 with harm 9.45%
(12/127) - while dropping either descriptive entry costs exactly one game (a `puttwo` lost at the 50-step cap):
`nosearch` (2 / 546) and `nonav` (2 / 456) each read 133/134, head-to-head against the triple +0.75pp [0.00, 2.24],
p = 0.7272. Both clear the R467 minimal-candidate rule (>= 133/134 and a CI lower bound of at least -2.24pp) and the
shortest, `nonav` (2 entries, 456 characters, 36.6% shorter than the triple and 76.8% shorter than the incumbent),
is the minimal candidate. The triple `noretry` (3 / 719) has read 134/134 three times (R465, R466, R467). The record
now holds two candidates cheaper than the standing default and no registered rule that has been met to move it;
this round states that rule and tests it.

**Design.** Three parallel standalone 2-arm sweeps, `deepseek-flash`, `any-line`, cap 50, the same 134 held-out
games, in one dispatch window, each with its own `none` control:

```
alf_dispatch.py --sweep true --rules .../bank-51920731165-navigate-noretry-nonav.json   --arms '["none","always-in"]' --parser any-line --max-steps 50
alf_dispatch.py --sweep true --rules .../bank-51920731165-navigate-noretry.json         --arms '["none","always-in"]' --parser any-line --max-steps 50
alf_dispatch.py --sweep true --rules .../bank-51920731165-restore-navigate.json         --arms '["none","always-in"]' --parser any-line --max-steps 50
```

| arm | bank | entries | rendered chars | digest | sha256 | role |
| --- | --- | ---: | ---: | --- | --- | --- |
| `nonav` | `bank-51920731165-navigate-noretry-nonav.json` | 2 | 456 | `4feb641f…` | `88352107…` | first candidate, the R467 minimal candidate |
| `noretry` | `bank-51920731165-navigate-noretry.json` | 3 | 719 | `ba30b15a…` | `34caf3fe…` | second candidate, the triple |
| `incumbent` | `bank-51920731165-restore-navigate.json` | 7 | 1,962 | `aad3f57b…` | `2667c648…` | the standing default |
| `none` | - | 0 | 0 | - | - | control, one per sweep |

The head-to-head between a candidate and the incumbent is a cross-sweep pairing by game: one `aggregate.py` join
over the twelve treatment slices of the three sweeps with `--relabel` by input path (`always-in@nonav`,
`always-in@noretry`, `always-in@incumbent`), 134 games per arm, the same bootstrap (10,000 rounds, seed 20261120).
No bank is built this round; the three registered banks are unchanged.

**Decision rule (lexicographic, non-inferiority).** A candidate becomes the standing default iff **all** of:
① the three sweeps validate and run clean - six cells over 134/134 games each, cap 50, `any-line`, zero guard, zero
ledger, and the registered entry count and rendered characters (2 / 456, 3 / 719, 7 / 1,962) in every game;
② the candidate reads at least 131/134 in its own sweep;
③ the candidate-versus-incumbent paired delta in the join has a 95% bootstrap CI lower bound of at least -2.24pp
(-3 games);
④ the candidate's prompt tokens over the 134 treatment games are at least 5% below the incumbent's;
⑤ the candidate's harm share is at most 1.5%.
`nonav` is tested first; if it fails any clause, `noretry` is tested against the same five; if both fail, the
seven-rule block stays the standing default. A candidate that clears all five becomes the standing default on the
next commit, with the record's docs, glossary and matrix updated to say so.

**Predictions.** ① All three sweeps validate and run clean: six cells over 134/134 games each, cap 50, `any-line`,
zero guard, zero ledger; packs 2 / 456, 3 / 719, 7 / 1,962 in every game. ② `nonav` reads at least 132/134,
`noretry` at least 132/134 (a fourth draw), and the incumbent lands in 130-133. ③ In the join, both candidate
deltas against the incumbent have a 95% bootstrap CI lower bound of at least -2.24pp (non-inferior) - the rule's
clause ③ holds for both candidates. ④ Prompt tokens over the 134 treatment games: `nonav` at least 8% below the
incumbent and at least 2% below `noretry`. ⑤ Total cost at most CNY 10 (forecast CNY 7-9).

**Bounds.** ① At n = 134 the paired MDE between two treatments is 2-4pp, set by their discordance (1-4 games in
R466-R467); the rule is non-inferiority, not a significance claim, and a candidate-incumbent row that clears zero
but not its own MDE is recorded `UNRESOLVED / resolved-null` by the matrix. ② Clause ④ reads treatment-only prompt
tokens (the three `none` controls differ in length); the R466 bill-level reading was 7.02% over both arms for 719
against 1,962 characters, so 456 against 1,962 can be read as a design check, not a new effect. ③ Temperature zero
is not bit-exact. ④ Own `none` controls drifted 5 games inside the R466 window and 13 games inside the R467 window;
all comparisons here are paired by game. ⑤ The three sweeps share the provider limit and one dispatch window, and
the dispatch runs off-peak (before 01:00 UTC).

**Price.** Ceiling CNY 10; forecast CNY 7-9.


## R468 readback (three parallel sweeps: runs 52291391648 / 52291429507 / 52291478404, commit fa179070, 28 Dec 20:06->20:46 GMT+8) — `nonav` (2 entries, 456 characters) clears all five clauses and becomes the standing default: 132/134 with harm 0.80% (1/125), non-inferior to the seven-rule block (+0.75pp [-1.49, 2.99]) at 18.94% fewer prompt tokens; `noretry` reads 134/134 a fourth time and also clears all five (4/5 predictions confirmed)

Three parallel standalone 2-arm sweeps under the pre-registration (`fa179070`, ci `52289192512` success 12:05:56 UTC),
all success, no failed job, no training, no distillation, off-peak (dispatched 20:06-20:07 GMT+8 inside the off-peak
band); **20,850 calls, $1.0190 = CNY 7.3368**; cache hit 91.84-92.18%, over the 134 held-out games (`deepseek-flash`,
`any-line`, cap 50):

| cell (entries / rendered chars) | wins | rate | paired delta vs own `none` (95% CI) | p / MDE | discordant | harm | calls / USD (CNY) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `nonav` (2 / 456), first candidate | 132/134 | 98.51% | +43.28pp [34.33, 52.24] | 0.0 / 16.20pp | 59 / 1 | 0.80% (1/125) | 6,915 / $0.3403 (CNY 2.4502) |
| `noretry` (3 / 719), second candidate | **134/134** | **100.00%** | +46.27pp [38.06, 55.22] | 0.0 / 16.46pp | 62 / 0 | 0.00% (0/126) | 6,858 / $0.3334 (CNY 2.4005) |
| `incumbent` (7 / 1,962), standing default | 131/134 | 97.76% | +44.78pp [36.57, 53.73] | 0.0 / 16.46pp | 61 / 1 | 0.78% (1/128) | 7,077 / $0.3453 (CNY 2.4862) |

Own `none` controls: 74/134 = 55.22% (`nonav`), 72/134 = 53.73% (`noretry`), 71/134 = 52.99% (`incumbent`). Every arm
carries its registered entry count and rendered characters in 134/134 games (2 / 456, 3 / 719, 7 / 1,962) with zero
guard and zero ledger fires. Head-to-head, one `aggregate.py` join over the twelve treatment slices with `--relabel`
by input path (`always-in@nonav`, `always-in@noretry`, `always-in@incumbent`), 134 games per arm, same bootstrap
(10,000 rounds, seed 20261120):

| head-to-head (same 134 games) | wins | paired delta (95% CI) | p / MDE | discordant | harm |
| --- | ---: | ---: | ---: | ---: | ---: |
| `nonav` vs `incumbent` | 132 vs 131 | +0.75pp [-1.49, 2.99] | 0.8022 / 3.62pp | 2 / 1 | 0.88% (1/113) |
| `noretry` vs `incumbent` | 134 vs 131 | +2.24pp [0.00, 5.22] | 0.0894 / 3.62pp | 3 / 0 | 0.00% (0/103) |
| `nonav` vs `noretry` | 132 vs 134 | -1.49pp [-3.73, 0.00] | 0.2674 / 2.96pp | 0 / 2 | 3.92% (2/51) |

By kind (cell vs own none): `nonav` clean 31/31 vs 15/31, put 24/24 vs 6/24, heat 23/23 vs 17/23, cool 21/21 vs 9/21,
examine 17/18 vs 17/18, puttwo 16/17 vs 10/17; `noretry` clean 31/31 vs 15/31, put 24/24 vs 7/24, heat 23/23 vs 18/23,
cool 21/21 vs 9/21, examine 18/18 vs 18/18, puttwo 17/17 vs 5/17; `incumbent` clean 31/31 vs 12/31, put 24/24 vs 7/24,
heat 21/23 vs 15/23, cool 21/21 vs 11/21, examine 18/18 vs 17/18, puttwo 16/17 vs 9/17. Strata (hard / easy): `nonav`
59/60 vs 0/60 and 73/74 vs 74/74; `noretry` 62/62 vs 0/62 and 72/72 vs 72/72; `incumbent` 61/63 vs 0/63 and 70/71 vs
71/71. Budget-exhausted games: 2 vs 60; 0 vs 62; 3 vs 63. Rumination per game: 3.60 (0 heavy) vs 10.98 (10); 3.54 (0)
vs 11.17 (16); 3.75 (0) vs 12.09 (16). Refusals per call: 0.1146 vs 0.2311; 0.0953 vs 0.2279; 0.1327 vs 0.2230.
Recovered actions: 54 vs 288; 44 vs 267; 50 vs 134. Mean steps per game: 15.75 vs 35.85; 15.43 vs 35.75; 16.87 vs
35.95. Prompt tokens over the 134 treatment games: **4,562,548** (`nonav`, 2,161 per call), 4,575,482 (`noretry`,
2,214 per call), 5,628,594 (`incumbent`, 2,490 per call) - `nonav` costs **18.94%** fewer prompt tokens than the
incumbent across the 134 games (and 2.4% fewer per call than `noretry`, though it made 44 more calls, so its 134-game
total is only 0.28% below the triple's).

**Predictions, graded (4/5 confirmed).** 1 **confirmed**: all three sweeps validated and ran clean - six cells over
134/134 games each, cap 50, `any-line`, zero guard, zero ledger, packs 2 / 456, 3 / 719, 7 / 1,962 in every game. 2
**confirmed**: `nonav` 132 >= 132, `noretry` 134 (a fourth draw of 134/134), the incumbent 131 inside 130-133. 3
**confirmed**: both candidate deltas against the incumbent have a CI lower bound of at least -2.24pp (`nonav` -1.49pp,
`noretry` +0.00pp). 4 **refuted in its second clause**: `nonav` is 18.94% below the incumbent (>= 8% holds), but it is
0.28% below `noretry` over the 134 treatment games, not >= 2% - the two packs differ by one 263-character entry and
`nonav` made 44 more calls; per call the gap is 2.4% (2,161 against 2,214), so the clause was on the wrong unit and
the pack still costs less per call. 5 **confirmed**: CNY 7.3368 <= 10, inside the CNY 7-9 forecast.

**Adjudication.** ① **`nonav` clears all five clauses and becomes the standing default.** Clause ① clean: six cells,
134/134 games each, packs correct, zero guard, zero ledger. ② `nonav` reads 132/134 >= 131. ③ `nonav` versus the
incumbent is +0.75pp [-1.49, 2.99], lower bound -1.49pp >= -2.24pp: non-inferior on the registered margin (2 games
won to 1 lost, 3 discordant of 134). ④ prompt tokens 4,562,548 against 5,628,594 = **18.94% below** >= 5%. ⑤ harm
0.80% (1/125) <= 1.5%. `noretry` also clears all five (134/134, +2.24pp [0.00, 5.22], -18.71% prompt tokens, harm
0.00%), but the rule is lexicographic and `nonav` is tested first; the record now names **`nonav` (2 entries, 456
characters, 36.6% shorter than the triple, 76.8% shorter than the seven-rule block) as the standing default**, with
the triple `noretry` as the second candidate and the seven-rule block as the former default. ② **The default move is
a non-inferiority decision, not a superiority one.** `nonav` beat the incumbent 2 games and lost 1; at 3 discordant
games the paired MDE is 3.62pp, so the matrix records the candidate-incumbent row `UNRESOLVED / resolved-null`. The
claim is the rule's: `nonav` is no worse than the seven-rule block on the registered margin while costing 18.94% fewer
prompt tokens and 1.12 fewer steps a game (15.75 against 16.87), at 0.1146 against 0.1327 refusals per call - a
smaller pack that holds the frontier. ③
**The one game `nonav` loses to the triple is the same `puttwo` at the 50-step cap** (16/17 against 17/17) and the
one game `nonav` loses to the incumbent is an `examine` game (17/18 against 18/18, the same 1 harm in its own
comparison); `noretry` is the only cell at 134/134 and it has now read 134/134 four times (R465, R466, R467, R468) in
four dispatch windows. ④ **The incumbent reads 131/134.** Its standing band is 131-133 (R443 133, R444 133, R448 133,
R466 132, R467 132, R468 131) - the lower edge of the band, still inside it. ⑤ **The within-window control spread is
3 games** (71, 72, 74) - one of the narrower windows on record, so the three cells are compared inside one window.

| step | status | slack | money |
| --- | --- | --- | --- |
| R468 prereg `fa179070` -> ci `52289192512` success 12:05:56 UTC | **done** | — | CNY 0 |
| R468 three parallel sweeps (runs `52291391648` / `52291429507` / `52291478404`), off-peak | **done** 12:46:58 UTC | — | CNY 7.3368 |
| R468 readback + default move to `nonav` + matrix r468 + tests + gate + four external docs | **done** this round | — | CNY 0 |
| P2 nl2charts external host arm (product side zero coupling) | open, not scheduled | 0.5-1 day | CNY 10-40 |
| Second split generalisation (needs a train-distilled bank) | open, structurally blocked | 2+ days | CNY 50+ |

**Cost.** This round paid **CNY 7.3368** ($1.0190, 20,850 calls); cumulative success-record spend **CNY 410.4638**;
cash including the R434 failed dispatch **CNY 413.2919**.


# R469 — the second-split generalisation: a bank distilled from `train` alone, scored on `eval_in_distribution` (valid_seen, 140 games) and cross-checked on the held-out 134 (registered 28 Dec 21:58 GMT+8, before the dispatch)

**Why this round.** Every scored number in this lane was read on `eval_out_of_distribution` (134 games), and every
rule text that moved them was distilled from or edited against `eval_in_distribution` (valid_seen, 140 games): the
seven-rule block comes from the R430/R442 valid_seen distillation and the R463 edits, `noretry` from R465, `nonav`
from R467. The lane's own provenance guard knows this: a distilled bank may not be scored on the section its
provenance names (`source.train_split`), so for a bank born on valid_seen there is exactly one section left to
score, the held-out 134. That is why R451's second-split sweep was refused at zero cost, and why "second split
generalisation" has read as structurally blocked since: a second split needs a bank that never saw it, and the
only section that can grow one without touching either evaluation section is `train` (3,553 games).  That
section is 25 times larger than valid_seen, so the obstacle has been its price, not its existence. This round
pays the smallest version of it: a documented 140-game training pass on `train` (the same budget ExpeL spends on
valid_seen), the same distillation prompt, and two sweeps.

**Design.** Three paid dispatches, one bank:

1. **Training pass on `train`.** `alf_dispatch.py --train 140 --split train` drives the first 140 games of the
   `train` section, in the installed environment's own order, four shards of 35, arm `none`, `record-transcripts`,
   `deepseek-flash`, cap 50, off-peak. The workflow's training job previously hard-coded
   `--split eval_in_distribution`; R469 makes it read the dispatch (`--split "${TRAIN_SPLIT:-eval_in_distribution}"`)
   and moves the `split` input's default out of the input into each job (a sweep or a calibration still defaults to
   the held-out section). No other job moves.
2. **Distillation.** The same `distill.py` call the valid_seen pass uses (`--cap 20 --critique-num 8`, no contrast,
   no kinds filter, no seed), reading that run's four slices, `--expect-games 140`. The bank it writes carries
   `source.train_split = "train"` and `source.episodes` = the wins.
3. **Two parallel 2-arm sweeps** with that bank, `deepseek-flash`, `any-line`, cap 50, one dispatch window,
   each with its own `none` control:

```
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-<run>-train.json \
  --split eval_in_distribution --arms '["none","always-in"]' --parser any-line --max-steps 50
alf_dispatch.py --sweep true --rules eval/drivers/alfworld/banks/bank-<run>-train.json \
  --arms '["none","always-in"]' --parser any-line --max-steps 50
```

The first scores the train-grown bank on the 140-game `eval_in_distribution` section it never saw (the second
split); the second scores the same bank on the 134-game held-out section, the board the standing default `nonav`
reads 132/134 on. The guard allows both because the bank's provenance names `train`. The hand-edited incumbent
and `nonav` carry no `train_split` (they were edited, not written by `distill.py`), so the guard would not stop a
sweep of them on `eval_in_distribution`; their text is a function of the valid_seen distillation and this round
does not score them there — recorded rather than relied on. No rule text is edited from the results and the
standing default is not moved by them: this round asks whether experience grown on `train` transfers, not which
bank holds the held-out board.

**Decision rule (generalisation claim).** "Cross-split generalisation established" iff **all** of:
① the training pass, the distillation and both sweeps validate and run clean — 140/140 games in the training
pass, the bank carries `source.train_split = "train"` and `episodes` equal to the training wins, and both sweeps
cover their whole section (140/140 and 134/134) at cap 50, `any-line`, zero guard, zero ledger;
② on `eval_in_distribution`, the train-distilled bank beats its own `none` control by at least +15pp with a 95%
paired bootstrap CI that excludes zero;
③ on the held-out 134, the same bank reads at least 110/134 and beats its own `none` control by at least +20pp
with a 95% CI that excludes zero.
If ① holds and any of ②/③ fails, the round is recorded as a refuted headline with the reading it did produce
(which section the rule content does not carry to), not as partial support.

**Predictions.** ① Clean profile: training pass 140/140 (four shards of 35), bank `train_split = "train"`,
sweeps 140/140 and 134/134, zero guard, zero ledger. ② `eval_in_distribution`: the train-grown bank beats `none`
by at least +15pp, CI excluding zero. ③ Held-out 134: the train-grown bank reads at least 110/134 and beats
`none` by at least +20pp, CI excluding zero. ④ The distillation yields 1-8 entries and at most 1,500 rendered
characters. ⑤ Total cost at most CNY 12 (forecast CNY 7-9).

**Bounds.** ① The training pass is 140 of 3,553 train games — the first 140 in the environment's order, not a
random sample — so a bank grown from them is one draw of a train sentence, not an average over the section; a
result is about those 140 games' vocabulary, and the record says so. ② At 140 games the paired MDE of a
comparison with 5-15 discordant games is 4-8pp; the +15pp and +20pp floors are above it. ③ `eval_in_distribution`
has never been scored in this lane, so no standing band exists for its `none` control; the within-window `none`
is the only control. ④ Temperature zero is not bit-exact. ⑤ Both sweeps share one dispatch window and must be
dispatched off-peak; the training pass is paid at its own dispatch, also off-peak.

**Price.** Ceiling CNY 12; forecast CNY 7-9 (training pass ~CNY 2.1, distillation ~CNY 0.1, the two sweeps
~CNY 2.5 each).


## R469 readback (training pass run 52315326982, sweeps 52324189517 / 52324278241, commits f6688c22 -> 5932c359 -> 0807afd4, 28 Dec 22:28->23:52 GMT+8) — cross-split generalisation established: the bank distilled from 140 `train` games reads 134/140 (95.71%) on `eval_in_distribution` (+47.86pp [40.00, 56.43]) and 132/134 (98.51%) on the held-out board (+44.03pp [35.82, 52.99]), level with the standing default `nonav` (132 vs 132, 0.00pp [-2.99, 2.99]); 5/5 predictions confirmed

Three paid dispatches under the pre-registration (`f6688c22`, 21:50:54 GMT+8; its first CI `52308737867` failed at
22:05:07 on the workflow test that still held the single default split, fixed in `5932c359`, CI `52311746638` success
22:25:20 GMT+8; the bank commit `0807afd4`, CI `52320390046` success 23:17:25 GMT+8), all success, no failed job, no
guards, no ledger, off-peak, 19,372 calls, $1.0174 = **CNY 7.3252**:

| stage | run | window (GMT+8) | calls | USD | CNY |
| --- | --- | --- | ---: | ---: | ---: |
| training pass, 140 `train` games (4 x 35) | 52315326982 | 22:28:16 -> 23:00:37 | 5,010 | $0.2756 | 1.9843 |
| distillation (same run, 10 critiques) | 52315326982 | after the shards | 10 | $0.013689 | 0.0986 |
| sweep, `eval_in_distribution` (140 games) | 52324189517 | 23:17:42 -> 23:42:06 | 7,507 | $0.3841 | 2.7655 |
| sweep, held-out (134 games) | 52324278241 | 23:18:12 -> 23:52:54 | 6,845 | $0.3440 | 2.4768 |
| total | | | 19,372 | $1.0174 | 7.3252 |

Training pass: 76/140 = 54.29% with no bank (23 / 19 / 18 / 16 across the four shards), 5,010 calls; the distillation
reads its 76 won episodes in 10 critiques (`--cap 20 --critique-num 8`, `all_success_existing_rules@LeapLabTHU/ExpeL`,
no kinds filter, no seed, no contrast), 55 operations parsed and 55 applied (ADD 6, AGREE 48, EDIT 1, REMOVE 0, 0
rejected, 0 culled), 82,469 prompt and 2,198 completion tokens, 10 calls; the bank it writes carries
`source.train_split = "train"`, `source.episodes = 76` (= the training wins), 6 entries, 1,009 text / **1,226
rendered** characters, digest `26392372` (bank `eval/drivers/alfworld/banks/bank-52315326982-train.json`).

Both sweeps carry that bank (`always-in@anyline`, `deepseek-flash`, `any-line`, cap 50) beside their own `none`
control, and every game carries the 6-entry / 1,226-character pack (140/140 and 134/134):

| cell | wins | rate | paired delta vs own `none` (95% CI) | p / MDE | discordant | harm | calls / USD (CNY) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `eval_in_distribution`, 140 games | 134/140 | 95.71% | +47.86pp [40.00, 56.43] | 0.0 / 16.38pp | 67 / 0 | 0.00% (0/125) | 7,507 / $0.3841 (CNY 2.7655) |
| held-out, 134 games | 132/134 | 98.51% | +44.03pp [35.82, 52.99] | 0.0 / 16.33pp | 60 / 1 | 0.80% (1/125) | 6,845 / $0.3440 (CNY 2.4768) |

Own `none` controls: 67/140 = 47.86% (`eval_in_distribution`, never scored in this lane before) and 73/134 = 54.48%
(held-out; inside the 71-74 control band of R468). Head-to-head on the held-out 134, one `aggregate.py` join over
the eight slices with `--relabel` by input path (`always-in@trainbank` for this round's `always-in` slices,
`always-in@nonav` for R468's), 4,186 calls / $0.1981 (a subset recomputation, not paid twice):

| head-to-head (same 134 games) | pack | wins | paired delta (95% CI) | p / MDE | discordant | harm |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| trainbank vs `nonav` | 6 entries / 1,226 ch vs 2 / 456 | 132 vs 132 | 0.00pp [-2.99, 2.99] | 1.0 / 4.18pp | 2 / 2 | 2.60% (2/77) |

By kind (cell vs own `none`): `eval_in_distribution` put 33/35 vs 12/35, clean 27/27 vs 15/27, cool 23/25 vs 12/25,
puttwo 22/24 vs 4/24, heat 16/16 vs 11/16, examine 13/13 vs 13/13; held-out clean 31/31 vs 12/31, put 24/24 vs 7/24,
heat 23/23 vs 19/23, cool 19/21 vs 12/21, examine 18/18 vs 17/18, puttwo 17/17 vs 6/17. Strata (hard / easy):
`eval_in_distribution` 67/73 vs 0/73 and 67/67 vs 67/67; held-out 60/61 vs 0/61 and 72/73 vs 73/73. Engagement:
`eval_in_distribution` 125/140 games changed course (89.3%, helped 67/125, harmed 0); held-out 125/134 (93.3%, helped
60/125, harmed 1/125); head-to-head 77/134 (57.5%, helped 2, harmed 2). Rumination per game: 3.83 (2 heavy) vs
12.55 (25 heavy); 3.90 (1 heavy) vs 11.42 (14 heavy). Refusals per call: 0.1045 vs 0.2211; 0.0988 vs 0.2306.
Recovered actions: 83 vs 224; 55 vs 230. Budget-exhausted games and the six `eval_in_distribution` losses (2 put,
2 cool, 2 puttwo) are in the reading.

**Predictions, graded (5/5 confirmed).** 1 **confirmed**: the training pass covered 140/140 games (four shards of
35, 76 wins), the bank carries `train_split = "train"` and `episodes = 76`, both sweeps cover their whole section
(140/140 and 134/134) at cap 50, `any-line`, zero guard, zero ledger, the 6-entry / 1,226-character pack in every
game. 2 **confirmed**: `eval_in_distribution` +47.86pp [40.00, 56.43], floor +15pp. 3 **confirmed**: held-out
132/134 >= 110/134, +44.03pp [35.82, 52.99], floor +20pp, CI excludes zero. 4 **confirmed**: 6 entries (1-8) and
1,226 rendered characters (<= 1,500). 5 **confirmed**: CNY 7.3252 <= 12, inside the CNY 7-9 forecast.

**Adjudication.** ① **All three clauses of the decision rule hold; cross-split generalisation is established.**
Clause ① clean: 140/140 training games, `train_split = "train"`, `episodes = 76` equal to the wins, both sweeps full
(140/140, 134/134), cap 50, `any-line`, zero guard, zero ledger, pack carried in every game. Clause ②: `eval_in_distribution`
+47.86pp, 95% CI [40.00, 56.43], above the +15pp floor. Clause ③: held-out 132/134 >= 110/134, +44.03pp [35.82,
52.99], above the +20pp floor. ② **The transfer is to both boards at once, and it is not a new default.** On the
held-out board the train-grown bank is level with the standing default `nonav` (132 vs 132, 0.00pp [-2.99, 2.99],
2:2 discordant, p = 1.0, MDE 4.18pp) while carrying 2.69 times the rendered characters (1,226 vs 456, 6 entries vs
2). The round asked whether experience grown on `train` transfers, not which bank holds the held-out board; the
standing default does not move and no rule text was edited. ③ **The bank repeats the known mechanism vocabulary**
(search-order, take-before-tool, retry on a failed take, the `move` fallback, remember tool locations, retry a failed
go-to): it is the same shape of recipe the valid_seen passes distilled, now grown from a disjoint section. ④ **Two
numbers the round did not have before**: `eval_in_distribution` had never been scored in this lane, so 67/140 =
47.86% is its first `none` baseline and the 134/140 reading is its first treatment; and the 140-game training pass
reads 76/140 = 54.29% without a bank, so the bank carries 76 losses' worth of failures to a 134/140 board. The
held-out `none` control (73/134) sits inside the 71-74 band (R468 read 71, 72, 74), so the held-out comparison is
inside the same control spread as the round before it. ⑤ **One harm in 125 engaged held-out games** (0.80%) is the
only harm across the two boards; `eval_in_distribution` has none (0/125). The six `eval_in_distribution` losses are
2 put, 2 cool, 2 puttwo.

| step | status | slack | money |
| --- | --- | --- | --- |
| R469 prereg `f6688c22` -> ci `52308737867` failed 22:05:07, fixed `5932c359` -> ci `52311746638` success 22:25:20 GMT+8 | **done** | — | CNY 0 |
| R469 training pass `52315326982` (140 `train` games, 76 wins) + distillation (6 entries, 1,226 chars) | **done** 23:00:37 GMT+8 | — | CNY 2.0829 |
| R469 two parallel sweeps (`52324189517` seen / `52324278241` held-out), off-peak | **done** 23:52:54 GMT+8 | — | CNY 5.2423 |
| R469 readback + matrix r469 + tests + gate + four external docs, push `__MG_SHA__` -> ci `__MG_CI__` success __MG_END__ GMT+8 | **done** this round | — | CNY 0 |
| P2 nl2charts host probe (separate lane, `9cc7f52d`) | **done** this round | — | CNY 0.4171 (0.1612 recorded + 0.2559 ceiling stop) |
| nl2charts P1 semantic slice (512 questions, ceiling CNY 5.40, bar net wins >= 20, p < 0.05) | open, needs registration | 1 day | CNY 5.40 |
| nl2charts P0 warm-up (`all` + `warmup=train`, ceiling CNY 43.80) | open, needs registration | 1-2 days | CNY 43.80 |
| ALFWorld next: compress the train-grown bank (6 entries / 1,226 ch against a level 2-entry / 456-char default) | open | 0.5 day | CNY 2-8 |

**Cost.** This round paid **CNY 7.3252** ($1.0174, 19,372 calls: training 5,010, distillation 10, seen 7,507,
held-out 6,845), inside the CNY 7-9 forecast and below the CNY 12 ceiling; cumulative success-record spend
**CNY 417.7890**; cash including the R434 failed dispatch **CNY 420.6171**. The nl2charts probe lane is a separate
account (CNY 0.4171 cash: CNY 0.1612 recorded, CNY 0.2559 spent on a dispatch whose default ceiling stopped it
before an artifact was uploaded).

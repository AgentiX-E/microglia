---
id: R516-longmemeval-reader-pricing
step: R516
opened: 2027-01-01
arms: cortex-notes-window-stem-time-budget48k-reader-pricing
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R516 — what does a stronger or a decomposed reader cost on the measured 48k arm?

**Registered** 2027-01-01, zero calls, before the fixture is derived and the record built, on the
claimed 48k record (`eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json`, sha256
`e967aacd…`, 440/500 = 88.0%, 99.92 s per task, answer usage recorded per task), its byte-identical
R512 replicate (439/500, prompt sha256 500/500 matched), the R515 comprehension anatomy ledger (19
comprehension misses = 3.8 pp, reader ceiling) and the committed rate card
(`eval/manifests/model-rates.json`, version 2, `deepseek-flash` and `deepseek-v4-pro` off-peak rows).

## The claim under test

R515 established that the 19 comprehension misses are a reader failure: the gold bullet is bullet 1
for 15/19, every answer token is present, only 10/19 answers occur verbatim, 5/19 replies refuse and
16/19 miss again in the R512 replicate. Every write-side and read-side mechanism priced so far
(R505 unselective index, R514 selective index, R508 self-check, R503 rehearsal) either exceeded the
CNY 6 arm ceiling or lost more than it gained. So the next lever is the reader itself, and the
question this round answers is **which reader-side candidate fits CNY 6 on the full 500-task
split**.

Three candidates are priced, each replacing only the answer call and keeping the judge call
unchanged (499 judge calls, CNY 0.1072, measured in R500):

- **A — `stronger-reader` (model swap).** The 500 answer calls run on `deepseek-v4-pro` at its
  committed off-peak row (miss 0.66, hit 0.022, out 1.98 USD/M). Prompt tokens, cached tokens and
  completion tokens are the R500 per-task measurements, so the swap is priced at the exact token
  flow the flash arm moved.
- **B — `decompose-then-answer` (two flash calls).** Pass 1 reads the pack with the same prompt as
  the R500 answer call and emits a bounded plan of at most 384 completion tokens (the facts it
  will use plus the arithmetic or aggregation it intends to do). Pass 2 sees only the question and
  that plan — 120 tokens of instruction plus 384 plan tokens — and answers with at most 512
  completion tokens (the R500 median reply is 205 tokens and its maximum is 4,096, so 512 is a
  planning cap rather than a truncation of the median).
- **C — `second-read` (two flash calls over the pack).** Pass 1 is the R500 answer call; pass 2
  reads the same pack again with the same prefix and answers with at most 512 completion tokens.
  This is the mechanism R503 and R508 already refuted on the read side; it is priced as a control
  so the ledger shows what the ceiling actually excludes.

## What is measured

From the committed R500 record only, at zero model calls and zero embedder calls:

- **Per-task token flow.** For each of the 500 tasks: answer prompt tokens `p`, cached prompt
  tokens `c`, answer completion tokens `o`, and the three judge token counts. No text is stored.
- **Bill per candidate.** Each call is priced at the committed off-peak row with the fixed
  CNY 7.2 conversion: `((p - c) x miss + c x hit + out x outRate) / 1e6 x 7.2`. The candidate's
  total is the sum over 500 answer calls plus the 499 unchanged judge calls; the baseline is the
  same arithmetic over the recorded flash answer calls, recomputed from tokens rather than read from
  `totals.cny`, and the difference between the two is reported (`recordDeltaCny`).
- **Ceiling test.** `fitsCeiling` iff the candidate total is at most CNY 6 (the R505/R514 arm
  ceiling). `multiplier` is total divided by the recomputed baseline.
- **Coverage projection.** A candidate replaces all 500 answer calls and targets the 19 R515
  comprehension misses. At the R514 gate of 8 recoveries (1.6 pp) the arm would read 448/500 =
  89.6%; if all 19 recovered it would read 459/500 = 91.8% (the current 88.0% ceiling within the
  read-side family). `deltaPerPpCny` is the incremental cost over the baseline divided by 1.6 pp.
- **Mechanism status.** Candidate C is marked `mechanismRefuted: true` because R503 (rehearsal, 13
  of 29 over 4,096 tokens unparsed, recorded as `answer_allowance`) and R508 (self-check, 6 gained
  against 25 lost, net -19) already measured the second-read family on this lane. A and B are
  unrefuted.

The fixture stores 500 rows of eight integers plus an id: no question, no answer, no reply, no pack
text. `--check` rebuilds the record byte for byte from the fixture.

## Gates (fixed before the record is built)

- **Affordability.** At least one unrefuted candidate has a total at most CNY 6.
- **Unique recommendation.** The recommended candidate is the cheapest unrefuted one that fits the
  ceiling; ties break toward the lower total, then by candidate id.
- **Gate reachability.** At the gate of 8 recoveries the projected accuracy is 448/500 = 89.6%,
  at least the current baseline plus 1.6 pp; the full-19 projection is 459/500 = 91.8% and is
  reported beside the family oracle (91.2%) rather than gated, because the oracle is an empirical
  ceiling of the read-side family and not a threshold.
- **Baseline reproduce.** The recomputed baseline total is within CNY 0.01 of the record's reported
  CNY 2.9952; otherwise the token flow is judged not to reproduce the recorded bill and the whole
  ledger is refused.

`dispatchRecommended` is always false: a pricing ledger never authorises a purchase, and no paid arm
is registered by it. `outcome` is `proceed` iff an unrefuted candidate fits the ceiling.

## Prediction

- **A is priced out.** `deepseek-v4-pro` totals between CNY 10 and CNY 14 (the prompt is 5.29M
  tokens of which 3.44M are cached, and the pro off-peak rows are 4.4x miss / 7.3x hit / 3.3x out),
  so `fitsCeiling` false.
- **B fits.** `decompose-then-answer` totals between CNY 4.0 and CNY 4.8 (pass 1 pays the pack
  prompt a second time plus 384 output tokens, pass 2 pays 504 uncached prompt tokens plus 512
  output tokens per task), so `fitsCeiling` true and it is the recommendation.
- **C is priced out.** `second-read` totals between CNY 5.8 and CNY 6.6 with the observed cache
  split; its no-cache variant is above CNY 9. Whether C lands above or below CNY 6, it is marked
  `mechanismRefuted` and cannot be recommended.
- **Exactly one unrefuted candidate fits the ceiling**, with headroom between CNY 1.0 and CNY 2.0.
- **Outcome `proceed`**, `recommended` `decompose-then-answer`, `dispatchRecommended` false.

## Decision rule (fixed before the record is built)

- The fixture is **built** iff it validates: 500 rows, each with `promptTokens ≥ 1`,
  `0 ≤ cachedTokens ≤ promptTokens`, `completionTokens ≥ 0` (the parsed failures carry zero answer
  usage and are carried as zero rows rather than dropped), judge counts non-negative, and exactly
  one row per R500 task id.
- The record's aggregates are arithmetic over the fixture rows at the committed rate card; every
  verdict flag is a threshold comparison of the registered gates.
- A candidate is `affordable` iff `totalCny` at most CNY 6. The recommendation is the cheapest
  affordable candidate with `mechanismRefuted` false; when none exists the outcome is `retire`.

## Refutation

- **Affordability refuted.** If no unrefuted candidate totals at most CNY 6, the claim that a
  reader-side candidate fits the ceiling is refuted and the outcome must be `retire`.
- **Decomposition refuted.** If `decompose-then-answer` totals above CNY 6, the predicted
  recommendation is refuted.
- **Model swap refuted.** If the `stronger-reader` total is at most CNY 6, the claim that the
  stronger model is priced out is refuted.
- **Baseline refuted.** If the recomputed baseline differs from the recorded CNY 2.9952 by more
  than CNY 0.01, the token flow no longer explains the recorded bill and every number is refused.
- **Replay.** If any recorded number is not recomputable from the stored fixture, or the replay
  refuses the record, every number in it is refuted.

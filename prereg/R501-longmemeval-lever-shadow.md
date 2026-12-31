---
id: R501-longmemeval-lever-shadow
step: R501
opened: 2026-12-31
arms: cortex-notes-window-stem-time-budget48k
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R501 — which lever is left at the claimed 48k rung? A zero-call LongMemEval-S lever shadow

**Registered** 2026-12-31 against the released LongMemEval-S fixture (sha256 `fbad039f…`), the R493
hash-only locus fixture and the committed R500 48k record
(`poc-memory-lane-full-lme-window-budget48k-r500`, 440/500 = 88.0%). Zero calls, CNY 0.

## The claim under test

R500 bought the second rung of the pack-budget ladder (`budget48k`: limit 48, maxChars 48,000)
against a fresh `budget32k` baseline and claimed it: 440/500 against 426/500, exact McNemar
p = 0.006611, +2.8 pp. The claimed arm's 60 remaining errors split into `full` 19 (gold tokens in
the pack, answer wrong), `unscored` 19, `truncated` 10, `numeric` 10, `unretGold` 2. The ladder's
third rung (`budget64k`) was projected near +0.6 pp before this round existed, and the read-side
polarity and validity levers were measured at the 16k rung where polarity did not help and the
validity field added text without a class change.

This round asks the question the R500 report deferred: **at the claimed 48k baseline, is there a
lever whose projected gain clears the paired resolution of a 500-task test, and what does it cost?**
The candidate families are the next budget rung, a depth-only change at the same budget, two
write-form window changes at the same budget, and the read-side polarity/validity treatments at the
48k baseline.

## What is measured (zero calls, CNY 0)

**Configurations.** All keep the baseline arm's lexical treatment (stemming on, relative time
normalized at ingestion, window granularity, fresh in-memory cortex store per task):

1. `window-1600-48k` — the claimed R500 preset `cortex-notes-window-stem-time-budget48k`: window
   1,600 characters, limit 48, budget 48,000. The shadow baseline.
2. `window-1600-64k` — the next budget rung: window 1,600, limit 64, budget 64,000.
3. `window-1600-48k-limit64` — depth-only probe: limit 64 at the same 48,000 budget, to separate
   "more candidates" from "more characters".
4. `window-3200-48k` — wider write unit: window 3,200, limit 48, budget 48,000.
5. `window-800-48k` — finer write unit: window 800, limit 48, budget 48,000.
6. `window-1600-48k-polarity-head` — the R395 read-side policy (head placement) on the 48k baseline.
7. `window-1600-48k-polarity-tail` — the R397 read-side policy (tail frame, no reorder).
8. `window-1600-48k-validity` — the R410 validity span annotation on the 48k baseline.
9. `window-1600-48k-polarity-head-validity` — the R410 combined treatment on the 48k baseline.
10. `window-3200-64k` — the wider write unit at the 64k budget (interaction probe).

> The configuration list was sized with an exploratory replay whose numbers were not recorded; the
> gates, the decision rule and the verdict fields below were fixed before the recorded derivation ran.

**Per configuration**, over the 500 tasks and the 390 scored (answerable) tasks of R492/R493:

- mean rendered pack characters, mean hits returned, mean bullets admitted, empty packs, the count
  of tasks whose gold answer session has a `(id)` marker in a bullet (`goldVisible`), the count
  whose gold session sits on the first bullet (`goldAtHead`), and the mean gold-session dose
  (zero-based bullet position over the visible tasks);
- gold-token classes (the R493 classifier on the rendered pack: `present`, `truncated`,
  `unretGold`, `unretOther`, `computed`, `numeric`) and the task-class counts by the R493
  precedence;
- **recovery** against the shadow's own baseline: baseline `truncated` tasks that become `full`,
  baseline `full` tasks that stop being `full`, and the net change in `full` tasks;
- **projected accuracy**: the committed R500 48k record's accuracy for each task class applied to
  this configuration's task-class distribution, in pp — a projection, not a measurement;
- prompt growth as the ratio of mean pack characters to the baseline's.

**Baseline agreement.** The shadow replays each task in a fresh in-memory store, while the
committed R500 record ran under the lane's store layout, so the shadow baseline is first compared
with the committed baseline task class on every task.

## Prediction

- **`baselineReproduces`**: the shadow baseline agrees with the committed R500 48k baseline task
  class on at least 0.90 of the 500 tasks (the 16k shadow measured 96.8 pp).
- **`rungQualifies` is false**: the 64k rung projects a positive delta below the 1.5 pp gate at a
  prompt ratio near 1.33.
- **`readSideQualifies` is false**: polarity and validity reorder or annotate the pack and do not
  move token classes at the 48k baseline; the head policy lowers the gold-at-head share.
- **`writeFormQualifies` is false**: wider and finer windows trade depth for breadth at 48k.
- **`depthOnlyDiffers` is false**: with 48 hits already filling the 48,000-character pack, a 64-hit
  limit at the same budget changes nothing.
- **Therefore no paid arm is dispatched this round**: `dispatchRecommended = false`.

## Decision rule (fixed before the record is built)

- A candidate config **qualifies** for a paid pair iff its projected accuracy delta is at least
  **+1.5 pp**, its projected prompt ratio is at most **1.6**, and its net change in `full` tasks is
  at least **0**. The +1.5 pp gate is below the paired test's resolution at the observed
  discordance (about 2.2 pp at 500 tasks and 25 discordant pairs); a projected effect under it is
  not worth a pair whose own p-value would be expected to miss 0.05.
- If `baselineReproduces` is true **and** at least one candidate qualifies, the next round (R502)
  pre-registers a fresh paid pair for the best qualifying candidate (highest projected delta, then
  lowest prompt ratio, then table order), with a pair ceiling of the projected pair cost rounded up
  to the next 0.5 CNY and never above CNY 9.40.
- If no candidate qualifies, **no paid pair is bought** on this lane from these levers; the record
  names the best candidate, its projected delta and its cost, and the residual error classes it
  leaves to the next mechanism.
- The shadow never authorises a purchase: `dispatchRecommended` is always false.

## Refutation

- **The shadow is not a measurement of accuracy**: if any figure from this record is quoted as an
  accuracy or as a leaderboard cell, the round is refuted. Every accuracy here is a projection that
  applies committed class accuracies to a replayed class distribution.
- **Agreement**: if the shadow baseline agrees with the committed record on fewer than 0.90 of the
  tasks, the replay is not the committed arm's replay and every class transition in this record is
  a fiction; the round is refuted.
- **Prediction falsified**: if a candidate clears the gate (projected delta at least +1.5 pp, prompt ratio
  at most 1.6, net full at least 0), the prediction that no lever is left at this rung is false and the next
  round buys the pair the decision rule names.
- **Mechanism**: if the depth-only probe changes any task class while the 64k rung also changes
  classes, the "budget is the binding term, not depth" reading is refuted and the record says so.

---
id: R504-longmemeval-unit-budget-shadow
step: R504
opened: 2027-01-01
arms: cortex-notes-window-stem-time-budget48k
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R504 — does a smaller write unit at the same 48k budget recover the truncated facts? A zero-call LongMemEval-S unit-budget shadow

**Registered** 2027-01-01 against the released LongMemEval-S fixture (sha256 `fbad039f…`), the R493
hash-only locus fixture and the committed R500 48k record
(`poc-memory-lane-full-lme-window-budget48k-r500`, 440/500 = 88.0%). Zero calls, CNY 0.

## The claim under test

R501 closed the deterministic levers at the claimed 48k rung: the 64k rung projected +0.58 pp, the
1,600-character window with a 64-hit limit was identical to the 48-hit limit (48 notes already fill
the 48,000 characters), and the 800-character window at the unchanged 48-hit limit recovered 3
truncated tasks for a net of zero `full`. R503 then retired the read-side rehearsal: it scored
423/500 against 440/500 (net −17, p = 0.003327) with 13 unparseable replies and 17 replies against
the 4,096 output cap.

R502 named the remaining coverage mechanism at 22 misses (`truncated` 10, `numeric` 10,
`unretGold` 2) with a `write-fact-index` ceiling of 4.4 pp, and the honest version of that idea
needs a model call per write unit. What can be measured for free first is its deterministic
shadow: **at the unchanged 48,000-character budget, does a smaller write unit with a hit limit
raised in proportion (so the same budget holds more, finer notes) move any token class?**

## What is measured (zero calls, CNY 0)

**Configurations.** All keep the baseline arm's lexical treatment (stemming on, relative time
normalized at ingestion, window granularity, fresh in-memory cortex store per task, budget fixed at
48,000 characters):

1. `window-1600-limit48` — the claimed R500 preset `cortex-notes-window-stem-time-budget48k`
   replayed offline. The shadow baseline.
2. `window-1600-limit96` — depth-only control at the unchanged unit size and budget.
3. `window-800-limit96` — half-size unit, double depth.
4. `window-400-limit192` — quarter-size unit, quadruple depth.
5. `window-200-limit384` — eighth-size unit, octuple depth.
6. `window-3200-limit24` — double-size unit, half depth (the coarse control).

**Per configuration**, over the 500 tasks and the 390 scored (answerable) tasks of R492/R493:

- mean rendered pack characters, mean hits returned, mean bullets admitted, empty packs, the count
  of tasks whose gold answer session has a `(id)` marker in a bullet (`goldVisible`), the count
  whose gold session sits on the first bullet (`goldAtHead`), and the mean gold-session dose;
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
  class on at least 0.90 of the 500 tasks.
- **The depth-only control is identical**: `window-1600-limit96` produces the same task-class
  vector as the baseline, as R501's depth-only probe did.
- **The unit-budget family saturates**: the finer windows recover a few `truncated` tasks (at most
  about one in twenty) and lose `full` tasks elsewhere, so `netFull` stays at or below zero.
- **No candidate qualifies**: every projected delta stays under the +1.5 pp gate, so
  `dispatchRecommended = false` and no paid pair is bought on this lane from these levers.
- **The next lever needs a model**: because a deterministic index cannot invent a fact the
  transcript never states and the finer-unit shadow does not lift the classes, the next candidate
  on this lane is a write-side fact index that pays one extraction call per write unit, or a
  read-side answer allowance that fits the output cap (R503's failure mode).

## Decision rule (fixed before the record is built)

- A candidate config **qualifies** for a paid pair iff its projected accuracy delta is at least
  **+1.5 pp**, its projected prompt ratio is at most **1.6**, and its net change in `full` tasks is
  at least **0**.
- If `baselineReproduces` is true **and** at least one candidate qualifies, the next round (R505)
  pre-registers a fresh paid pair for the best qualifying candidate (highest projected delta, then
  lowest prompt ratio, then registration order), with a pair ceiling of the projected pair cost
  rounded up to the next 0.5 CNY and never above CNY 9.40.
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
- **Prediction falsified**: if a candidate clears the gate (projected delta at least +1.5 pp,
  prompt ratio at most 1.6, net full at least 0), the prediction that no deterministic write lever
  is left at this budget is false and the next round buys the pair the decision rule names.
- **Saturation**: if the finer windows differ from each other in class vector, the reading that the
  unit-budget family saturates at the 800-character window is refuted and the record says so.

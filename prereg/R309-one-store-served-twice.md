---
id: R309-one-store-served-twice
step: R309
opened: 2026-12-14
arms: memory
sample: 120
gates: V1,V2,V3,V5,V6,V7,V8,V32,V44
recallFloor: 0
facadePair: off
trainDomain: retail
testDomain: retail
recallDomain: retail
distillUnit: correction
distillScope: edited
packBudget: 1200
taskSplit: official
trainTasks: 74
testTasks: 40
trials: 1
storePin: eval/pins/r92-retail.json
release: v1.0.1
---

# R309 — one store, served twice

**Registered** 2026-12-14. R308 pinned *which tasks* teach and measured what the pin leaves behind: two arms
against one list of fifteen failures came back with **16 items against 17, three or four statements in
common**, and `selection` read `0.00pp` in one dispatch and `−5.00pp` in another. Both intervals contained
zero, so the HARM did not replicate — and the two readings differ by five points on a grid whose treatment
is one variable. That five points is not noise around a fixed quantity; it is *two different stores being
compared*, and the decomposition called the difference "selection".

This round removes the second sample instead of measuring it. The store is written to a snapshot and the
next arm is served from that file, so `held` and `memory` differ by how the store is **used** and by nothing
about how it was **written**. The snapshot is produced inside the dispatch — the held arm writes, the memory
arm restores — and uploaded with the artefacts so the round that follows can name it as a committed
`storeFile` and buy no learn half at all.

## What this changes in the instrument, and why that is registered here

R308's `selection` could not be graded, because the rule that grades a harm reads a point estimate:

```
  if servedPacks > 0 and delta < -5pp: revert
```

At n=24 that branch fired on `−8.33pp` while the same reading carried a bootstrap interval of roughly
±21pp — a sample that could not resolve the 5pp bar it was being graded against, and 0.01pp was the
difference between "the memory harms" and "clear". The amendment registered here requires one of two things
before that branch fires: **the interval's upper end below zero**, or **at least 40 paired tasks**. The
significant branch is untouched, because a p-value is already the sample's statement about its own
precision.

The amendment is not a relaxation and it is stated with its direction: it can only *withhold* a revert, it
never adds one, and the branch it withholds under is named in the verdict (`below-bar-under-powered`) so the
reading is kept rather than dropped. Nothing in it raises the delta bar or lowers the p bar.

## Prediction

- **One digest, both arms.** The held arm's `learning.storeDigest` and the memory arm's
  `learning.restored.digest` are the same 64-character string, and both arms report the same item count.
  This is the round's primary reading: it is a hash of the items, not a comparison of the capped sample the
  artefact carries, so it either matches exactly or the store was not one store.
- **The memory arm buys no learn half.** Its `learning.rows` is 0 and its funnel's `corrections` is 0 while
  `stored` is 15 — a store that was not built by this dispatch and is served by it. The artefacts are read
  for this rather than the log, because "the restore happened" and "the restore was a no-op that fell
  through to a build" produce the same pass rate.
- **`selection` is a function of the store, not of the draw.** Two dispatches served the same committed
  snapshot must return the same `selection` to within the re-ranking's own sampling; this round measures the
  first dispatch and the second one is what R310 buys. If `selection` still moves five points across two
  runs of one snapshot, the store was never the cause and the finding belongs to the serving path.
- **Cost falls as well as variance.** Three arms × 40 tasks, no learn half on any arm, and no distillation
  on two of them: **≈ $0.60 (≈ ¥4.3)** at R308's measured per-episode rate.
- **The amendment moves exactly one committed reading, and it is the one it was written for.** R307's
  three-arm `selection` (`−8.33pp`, n=24, interval `[−29.17, +12.50]`) grades `below-bar-under-powered` and
  therefore `UNRESOLVED`. It is recomputed from its own rows (`--rewrite`), not edited. R308a (n=40, 0.00pp)
  and R308b (n=40, −5.00pp, which is not *below* the bar) do not move, and every real pair in
  `eval/fixtures/tau2-l4-paired-readings.json` keeps its branch — the only rows the amendment can move are
  below the bar on fewer than 40 pairs, and the fixture carries none.

## Refutation

- **The two digests differ.** Then the restore did not happen and the memory arm built its own store — the
  R308 boundary is still in the instrument, and no number in the dispatch is a selection reading. This is a
  defect in this round's mechanism, not a finding about the memory.
- **`selection` comes back below −5pp with the interval's upper end below zero.** The finding survives an
  identical store: freezing one pack at the phase's start beats re-ranking every request, on the
  benchmark's own held-out tasks. The revert rule then applies to the product default and the three-arm
  decomposition retires as an instrument.
- **`selection` comes back at zero, with the interval excluding ±5pp.** Then re-ranking is worth nothing on
  this population *and* the grid is precise enough to say so — which retires the product claim rather than
  the store. The interval is the whole difference between this outcome and R308's `0.00pp`.
- **The memory arm's funnel does not read `corrections: 0`.** The restore fell through into a build: the
  dispatch is not this registration whatever its digests say, and the next round fixes the mechanism before
  spending on it.
- **Any committed reading other than R307's `selection` changes branch.** A fixture pair, or either R308
  record, moving means the amendment is broader than the one registered here — narrower than "a small
  sample", and it is withdrawn rather than re-argued.

## Cost

Three arms × 40 held-out tasks × one trial = 120 episodes. No learn half on any arm (the pin rebuilds it),
no distillation on the restoring arm, and no preflight call on it either. At R308's measured $0.0052 per
episode that is **≈ $0.62 (≈ ¥4.5)** at peak rate; the dispatch refuses above 40 tasks and refuses a
snapshot and a pin together before the first call.

## One correction to this registration, made before it was used

The first draft of the prediction above said the amendment *moves no committed reading*, reasoning from the
fixture alone. The check chain falsified that within the same round: `eval:three-arm --check` refused R307's
record, because the reading is recomputed from its own rows and the rule that grades it had moved. That is the
check working — the record was not edited by hand, it was re-derived with `--rewrite` — and the prediction is
stated here as what it can actually claim: the amendment moves the reading it was written for, and nothing
else.

## A second correction, made after the dispatch stopped before evaluation

The first dispatch of this registration stopped on the memory arm before it ran any episode, on two mechanism
defects, neither of which touches a result:

- The workflow's `train_tasks` defaulted to 8, while this registration names 74. A pin intersects the split's
  learn half, so the fifteen-failure list contributed `1 of 8` and the held arm wrote a one-item snapshot.
  The prediction above reads `stored is 15` because the registration was written for 74; the re-dispatch passes
  `train_tasks=74`.
- The memory arm's store was restored correctly and then refused by `V0-instrument-ready`: `funnelVerdict`
  reads a chain from a correction to a stored item, and a restored arm has none (`0 admitted -> 1 stored`).
  The funnel now carries `restored: N` and `V0` grades it with `restoredVerdict` (no learning stage carried
  anything, `stored` equals `restored`, at least one item servable). The same round found that `restored` and
  `storeDigest` were dropped by the hand-written `learning` projection of the arm record; both are now declared
  in `LEARNING_FIELDS` and carried.

The reference and held arms of that stopped dispatch did run to completion and their logs print rates; no
`selection` was computed from that partial grid and those rates are not read as a result. The re-dispatch under
the corrected mechanism is the registered reading.

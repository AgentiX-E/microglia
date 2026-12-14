---
id: R308-three-arms-one-store
step: R308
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

# R308 — the same store, asked three ways

**Registered** 2026-12-14. R307 split the net memory effect into `knowledge` and `selection` and read
`selection = −8.33pp` (HARM) on 24 tasks. It also wrote down the one thing that reading could not survive:
the two memory arms distilled **3 items against 4**, because the learn half was run once per arm and the
distiller is a sample. So the −8.33pp has two candidate causes and R307 said so rather than choosing one.

This registration removes the larger of them. `storePin` rebuilds the learn half from a list of failures
instead of running it, and the correction text for a task is read from `evaluation_criteria.actions` — data
the corpus publishes. Both memory arms therefore distil the *same corrections*, and no arm samples which
tasks taught. The pin is `eval/pins/r92-retail.json`: 15 of the benchmark's 74 retail learn tasks, drawn on
v1.0.1 with deepseek-flash as both agent and judge, which is the release and the backbone this arm runs.

The sample moves with it: `taskSplit: official` scores the benchmark's own **40** held-out tasks rather than
R307's cut of 24, and the ceiling in the dispatch is raised from 24 to 40 for a pinned run because no arm
buys a learn half. At 40 paired tasks the reading resolves about 22pp rather than 28.6pp — still coarser
than the effect, which is stated here rather than discovered at readout.

## What the pin cannot fix, and how it is reported

The distiller. A pinned arm still asks a sampled model to turn fifteen corrections into knowledge, and that
model refuses a claim it would have kept on another draw. The dispatch measures this instead of assuming it
away: `storeIdentical`, the shared-statement count and the two character totals are printed before the
reading, and the write-up carries them beside `selection`.

That is the honest boundary and it is also the reason for the next registration: the fix is a *snapshot*
(`TAU_STORE_FILE`), which pins the items rather than the list that produces them. This arm is what prices
that work — if the two stores come back identical, the snapshot buys nothing and should not be built.

## Prediction

- **One list taught both arms.** Both memory arms carry a `pin` block whose `source` is
  `eval/pins/r92-retail.json` and whose `failures` is 15. An arm without the block ran its learn half and
  is not this registration's arm whatever its score says.
- **The store is one store, or the report says how far from one it is.** `storeIdentical=true` with 15
  shared statements would mean the distiller is deterministic on a pinned correction set; `false` is the
  R307 boundary surviving the pin, and either way the count, the two character totals and the differing
  statements are printed before the reading.
- **`selection` is the reading, `knowledge` is quoted.** On 40 paired tasks the resolution is ≈22pp, so a
  sixteen-point `knowledge` is expected to return `UNRESOLVED` again; it is carried to keep the
  decomposition additive, not to rank it.
- **Cost stays under ¥10.** No learn half on any arm: 120 episodes against R307's 72 episodes plus two
  learn halves. A dispatch that spent more bought something this registration did not ask for.

## Refutation

- **`selection` comes back at or above −5pp.** Then R307's HARM was the store difference, the per-request
  re-ranking is not implicated, and the product default stays as it is. This is the outcome that would
  retire the finding rather than the feature.
- **`selection` stays below −5pp with a served pack.** The finding survives a pinned teaching set: on the
  benchmark's own held-out tasks, freezing one pack at the phase's start beats re-ranking every request.
  The revert rule applies to the product default, not to the instrument.
- **`storeIdentical=false`.** The distiller is a second sample even when its input is fixed, and no
  reading on this grid can separate "the store said something different" from "the pack chose differently".
  That outcome makes the snapshot pin (`TAU_STORE_FILE`) the next round rather than an option, and it is
  priced before it is built.
- **An arm carries no `pin` block, or the two blocks disagree.** The dispatch is not this experiment: the
  half was run rather than rebuilt, and every number in it belongs to a different registration.

`knowledge` is registered as the second reading and no decision hangs on it: R307 read +16.67pp with an
interval of `[0.00, 37.50]`, and 40 tasks cannot resolve a sixteen-point effect either. It is quoted to keep
the decomposition additive, not to rank anything.

## Cost

Three arms × 40 held-out tasks × one trial = 120 episodes, and no learn half on any arm: the pinned half is
rebuilt from the corpus, which is 74 episodes per arm that this registration does not buy. At R307's
measured $0.0052 per episode that is **≈ $0.62 (≈ ¥4.5)** at peak rate, and the dispatch refuses above 40.

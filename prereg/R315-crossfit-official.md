---
id: R315-crossfit-official
step: R315
opened: 2026-12-15
arms: memory
sample: 40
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
trials: 4
temperature: 0
storeFile: eval/stores/r309-retail.json
release: v1.0.1
---

# R315 — the official fold of the 114-task cross-fit, at four trials

**Registered** 2026-12-15. R314 showed that averaging four replicated grids cuts the 40-task
three-arm MDE to 0.50–0.60x the single-draw MDE (7.33 / 7.50 / 9.78pp) but still leaves all three
contrasts `UNRESOLVED`, and that resolving 5pp on 40 tasks costs R ≈ 9–16 grids. Buying resolution
through replicates is one axis; buying it through the benchmark's own corpus is the other: τ²
retail holds 114 tasks (74 train / 40 test) and the published pass^4 rows are scored over all 114
at four trials. The two directions of the benchmark's own boundary — `official` and
`official-swapped` — each answer a half from a store that never saw it; pooled, they tile all 114
tasks with six passes (3 arms × 4 trials) per task.

This registration buys the **official** fold (`learn 74`, `answer 40`) at `trials: 4`, restoring
`eval/stores/r309-retail.json` on both memory arms (the R313/R314 store) with `memory_layer: cortex`
and `temperature: 0`. The reversed fold is registered separately as `R315-crossfit-swapped` so each
shape is checked against its own ceiling and its own learn half.

## Prediction

- **The grid is the R314 grid with four trials.** 40 held-out tasks per arm; every arm records
  `trials: 4`, `sampling = {temperature: 0, seed: 300}`, model `deepseek/deepseek-flash`; every
  memory arm records `memoryLayer = {kind: cortex, storage: SqliteStorage, admit: 0.5}` and the
  reference records none. Each memory arm restores digest
  `8d3ae4e35b3e76459bf212c9370ebf6281bb6e227f587e10d5656afb26288e25` (12 items, `rows 0`,
  `distilled 0`, funnel `12 -> 12 -> 12`).
- **Pass^4 is the all-four reading.** Each task's row carries `trials: 4` and an `outcomes` list of
  four booleans; `passed_all` is true only when all four passed. The three pass^4 rates are below
  each arm's R314 one-trial pass^4 or equal to it (a stricter reading on the same tasks), and the
  per-task `successes` sums reconstruct the reported `pass4`.
- **Three arms, three contrasts, one instrument.** `eval:crossfit-arms` reads the fold with the
  R314/tau2 refusals (same task set across arms, one model/sampling/layer, reference carries no
  layer, held and live carry the same one) and emits knowledge / selection / net with
  task-clustered bootstrap intervals, the paired p-value, SE and MDE.
- **Cost.** Three arms at 40 tasks × 4 trials = 480 evaluated episodes, no learn half (restored
  store): predicted **$1.01 ± 0.25 (≈ ¥7.3)**, inside the round's ¥40 allocation.
- **The fold alone does not resolve 5pp.** At n=40 a single fold's three contrast MDEs stay above
  the 5pp bar (predicted 8–16pp), so the official fold's verdicts are read beside the reversed fold
  rather than as a board row on its own.

## Refutation

- **Void** if the grid does not restore the registered digest, does not write `memoryLayer` on both
  memory arms, does not carry four trials per task, or scores a task other than the official test
  half (the benchmark's own `split_tasks.json`). A run that cannot state its configuration is not a
  reading.
- **Mechanism fails** if `eval:crossfit-arms` refuses the fold for a leak, a duplicate task, a mixed
  configuration, or a malformed row, or if the measured bill exceeds $2.50 (≈ ¥18) for this fold.
- **Partial** if the fold is valid but one of the three contrasts loses its interval or p-value, or
  if trials were not actually driven at four (a per-task row with fewer than four outcomes).
- **Pass** if the grid is the registered configuration at four trials, all refusals hold, the cost
  lands within the prediction, and the fold is admitted by `eval:crossfit-arms` so it can be pooled
  with the reversed fold into the 114-task reading.

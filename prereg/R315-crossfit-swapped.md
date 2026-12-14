---
id: R315-crossfit-swapped
step: R315
opened: 2026-12-15
arms: memory
sample: 74
gates: V1,V2,V3,V5,V6,V7,V8,V32,V44
recallFloor: 0
facadePair: off
trainDomain: retail
testDomain: retail
recallDomain: retail
distillUnit: correction
distillScope: edited
packBudget: 1200
taskSplit: official-swapped
trainTasks: 40
testTasks: 74
trials: 4
temperature: 0
release: v1.0.1
---

# R315 — the reversed fold of the 114-task cross-fit, at four trials

**Registered** 2026-12-15. The benchmark's own boundary read backwards: the store learns from the
40 published test tasks and answers the 74 published train tasks, at `trials: 4`, with
`memory_layer: cortex` and `temperature: 0`. Combined with `R315-crossfit-official` (learn 74,
answer 40), the two folds cover all 114 retail tasks once each, every task answered by a store that
never saw it, at the board's own four trials.

Unlike the official fold this one has no committed snapshot for its learn half: the held arm writes
the store from the failures of the 40 learn tasks, and the memory arm restores exactly those bytes
(`TAU_STORE_WRITE` / `TAU_STORE_FILE`), so the two memory arms differ only in how they use the store.
The `official-swapped` shape is admitted by the R315 grid budget at 74 × 4 = 296 task-trials,
against a ceiling of 320.

## Prediction

- **The reversed fold is one split, two halves.** Every arm records the benchmark's own split with
  `train` = the 40 official test tasks and `test` = the 74 official train tasks; every scored task is
  in `test`, none in `train`; 74 tasks per arm; `trials: 4`; `sampling = {temperature: 0, seed: 300}`;
  model `deepseek/deepseek-flash`; both memory arms `memoryLayer = {kind: cortex, storage:
  SqliteStorage, admit: 0.5}`, reference none.
- **One store, two arms.** The held arm writes `store.json` from the learn half's failures; the
  memory arm restores the same file. Their digests and item counts are equal (the store may hold
  fewer than the 12 items of the official snapshot; its count and digest are whatever the 40-task
  learn half produced and are recorded, not assumed). If no learn task failed, both memory arms carry
  an empty store and that is recorded as a declared-empty arm, not silently replaced by the other
  snapshot.
- **Pass^4 is the all-four reading**, as in the official fold: 74 tasks × 4 outcomes per arm.
- **Cost.** 74 tasks × 4 trials × 3 arms = 888 evaluated episodes plus the learn half on the held
  arm (up to 40 episodes at one trial, plus its distillation): predicted **$1.95 ± 0.65 (≈ ¥14)**,
  so the two folds together stay around $3 (≈ ¥22), inside the round's ¥40 allocation and its ¥29
  peak-rate bound.
- **Pooled cross-fit.** `eval:crossfit-arms --fold official=... --fold swapped=...` pools the two
  folds into 114 unique tasks: `census` reports 114/114 evaluated, disjoint test halves 40 + 74,
  each fold's learned half disjoint from its own test half, learned union 114, and per-fold plus
  pooled knowledge / selection / net contrasts. The pooled MDE is predicted below a single fold's
  and above the 5pp bar (predicted 8–13pp at n=114); no contrast is expected to resolve at this
  sample unless a fold-consistent effect larger than that exists.

## Refutation

- **Void** if the arms do not share the same split, if a scored task is in that fold's learned half
  (a leak), if the two memory arms' stores differ, if `memoryLayer` is missing on the memory arms,
  or if the fold does not carry four outcomes per task.
- **Mechanism fails** if the measured bill exceeds $3.50 (≈ ¥25) for this fold, or if the grid
  budget refuses the registered shape, or if `eval:crossfit-arms` refuses the pair for overlapping
  tasks, different corpora, mixed configurations or a malformed row.
- **Partial** if the fold is valid but the learn half is empty (a declared-empty store would leave
  selection unmeasured; it is recorded rather than substituted) or if one contrast loses its
  interval or p-value.
- **Pass** if the reversed fold runs at the registered configuration and four trials, the two
  folds pool into a complete 114-task reading that `--check` recomputes to itself, and the cost
  lands within the prediction.

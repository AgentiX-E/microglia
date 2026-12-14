---
id: R310-one-store-repeated
step: R310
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
storeFile: eval/stores/r309-retail.json
release: v1.0.1
---

# R310 — the same committed store, a second time

**Registered** 2026-12-14. R309 served both memory arms one store for the first time and wrote it to
`eval/stores/r309-retail.json` (12 items, digest `8d3ae4e35b3e7645…`). Its `selection` read **0.00pp** on 40
paired tasks (3 lost, 3 gained; interval `[−12.50, +12.50]`). R308, which let each arm build its own store
from the same pinned list, had read 0.00pp in one dispatch and −5.00pp in the next. The question this round
asks is whether that five-point swing was the store being written twice or the serving path being sampled
twice: one committed snapshot, restored into both memory arms, buys the second reading with no learn half
and no distiller call at all.

## Prediction

- **One committed digest, three confirmations.** The committed file's digest is
  `8d3ae4e35b3e76459bf212c9370ebf6281bb6e227f587e10d5656afb26288e25` (12 items). Both memory arms'
  `learning.restored.digest` equal it, and both carry `restored.file = eval/stores/r309-retail.json`. Neither
  arm distils: `learning.rows = 0`, `learning.distilled = 0`, pipeline `events = 0`, and the funnel carries
  `restored: 12`, `stored: 12`, `servable: 12` with every learning stage zero.
- **Cost is the agents alone.** Three arms × 40 tasks with no learn episodes and no distillation:
  **≈ $0.27 (≈ ¥2.0)** at R309's measured $0.088 per arm.
- **`selection` is a property of the store, not of the draw.** R310's `selection` is compared with R309's
  `0.00pp`. Both intervals are ±12.5pp at n=40, so the registered outcome for "the store was the variance
  source" is a point estimate inside ±5pp of R309's reading; the refutation is a swing of 5pp or more with
  the digests identical.
- **The amendment's floor does not fire on a zero.** `selection` is above the bar and its interval contains
  zero, so it grades `UNRESOLVED`; `below-bar-under-powered` requires a delta below −5pp.

## Refutation

- **The digests differ from the committed file or between the arms.** The restore is not reading the
  committed store; the dispatch is not this registration and no reading in it is a replication. A gate,
  not a finding: `check-arm-store.py --require-one-store` asserts the two arms' digests are one string.
- **Either arm distils or builds a learn half.** `learning.rows > 0` or `distilled > 0` or a non-zero
  learning stage in the funnel means the restored shape fell through to a build, and the comparison is
  between two different treatments rather than two draws of one.
- **`selection` moves by 5pp or more while both arms restored one digest.** The store was not the source of
  R308's five-point swing; the serving path (agent sampling or per-request re-ranking) is. That is a finding
  about where the variance lives, and it moves the next round to the serving path rather than to cross-fit.
- **`selection` reads below −5pp with the interval's upper end below zero.** On one identical, committed
  store and 40 paired tasks, re-ranking on every request loses to a fixed pack — R309's −5pp refutation
  survives the store being frozen, and the revert rule applies to the product default.

## Cost

Three arms × 40 held-out tasks × one trial = 120 episodes, no learn half on any arm and no distillation on the
two memory arms. At R309's measured $0.088 per arm that is **≈ $0.27 (≈ ¥2.0)**; the dispatch refuses above
40 tasks and validates the snapshot path before the first call.

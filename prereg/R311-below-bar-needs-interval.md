---
id: R311-below-bar-needs-interval
step: R311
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

# R311 — a point estimate below the bar is not resolved harm

**Registered** 2026-12-14. R309 gave the below-bar revert branch a sample floor: a delta worse than −5pp with a served
pack fires when **either** the pair's interval ends below zero **or** `paired >= 40`. R310 tested that premise
with one committed store served twice and refuted it.

## What R310 bought, stated before anything is changed

- **The store was identical in both dispatches.** R309 (`49274217373`) and R310 (`49276392671`) restored
  `eval/stores/r309-retail.json`: digest `8d3ae4e35b3e7645…`, 12 items, `rows = 0`, `distilled = 0`,
  funnel `restored: 12 -> stored: 12 -> servable: 12` on both memory arms.
- **The reference arm moved without any treatment change.** Same 40 official held-out tasks, same seed and
  model, no memory: `pass^4` 0.750 in R309 and 0.875 in R310, with **9 of 40 tasks flipping** (7 up, 2 down).
  The memory arm flipped 8 tasks (2 up, 6 down); held flipped 8 (3 up, 5 down).
- **The same store produced opposite net readings.** R309: `selection 0.00pp`, `net +12.50pp`
  (UNRESOLVED). R310: `selection −5.00pp`, `net −10.00pp` with interval `[−22.50, +2.50]`, `p = 0.2891`,
  `detectablePp = 19.81`. The second reading graded **HARM** only through the `paired >= 40` clause of R309.
- **The premise of that clause is arithmetically false on this lane.** At n=40 the pair resolves ±17–22pp,
  not ±5pp; `detectable.ts` already states `tasksForDelta(0.05, 0.275) = 864` paired trials for the 5pp bar,
  and a 40-task single-trial grid cannot meet it. A count that is 21× short of the bar's price is not a
  resolution of the bar.

## The amendment

```
below -5pp && servedPacks > 0:
    fires  iff  ciHighPp is below zero AND paired >= REVERT_SAMPLE_FLOOR
    else   -> below-bar-under-powered (fires=false, reading kept)
```

Both resolutions are now required instead of either. Relative to R309 this can only **withhold** a revert —
it never adds one — and the significant branch (delta below zero and p below 0.05) is untouched. An interval that was
never estimated does not count as resolved; absence is "not resolved", as the type already states.

## Prediction

- **R310's net moves, and nothing else in the three-arm records does.** `poc-three-arm-r310.json`'s `net`
  contrast is recomputed with `--rewrite` from its own rows: `HARM -> UNRESOLVED` (`delta −10.00pp`,
  `ciHigh +2.50pp`, `paired 40`, interval contains zero). `poc-three-arm-r309`, `r308`, `r308b` and the base
  record keep every verdict: the only contrast below −5pp with `ciHighPp` below zero does not exist in them, and the
  only other below-bar rows either end above zero (`r308` base selection −8.33pp, n=24, upper +12.5pp) or sit
  at exactly −5.00pp (`r308b` selection, `r310` knowledge/selection), where the bar is strict and does not
  apply.
- **The R48 fixture row is withheld.** `eval/fixtures/tau2-l4-paired-readings.json` row R48 (`−6.00pp`,
  `paired 50`, 965 served packs) was recorded before the pair carried an interval (`ciHighPp` absent), so
  under the amended rule it grades `below-bar-under-powered` with `fires=false` and state `UNRESOLVED`. Its
  expectation is updated to the recomputed value; R47 (+12pp) and R49 (−4pp) do not move.
- **The significant branch is bit-for-bit unchanged.** Every fixture and test row that fires through
  `p` below 0.05 keeps `fires=true` and `significantly-negative`, whatever its interval or sample size.
- **A resolved interval at the floor still fires.** `ciHighPp` below zero with `paired >= 40` fires
  `below-bar-with-served-pack`; the reason line names both facts.

## Refutation

- **Any committed three-arm contrast other than R310's net changes verdict.** The amendment is broader than
  registered; it is withdrawn rather than re-argued.
- **A row that fires on the significant branch changes.** The amendment was not withhold-only; withdrawn.
- **R310's two dispatches do not carry one digest or one of them distilled.** The empirical premise is false,
  the rule change is not justified by this round, and it is withdrawn.
- **A row with an interval ending below zero at the floor stops firing.** The rule withheld a reading its own
  statement says it keeps; a defect in the implementation, fixed before the round closes.

## Cost

¥0. No model calls: one rule function, its tests, the fixture expectation, and one committed record rewritten
from its own rows.

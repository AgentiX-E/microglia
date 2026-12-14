---
id: R312-noise-floor
step: R312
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
temperature: 0
storeFile: eval/stores/r309-retail.json
release: v1.0.1
---

# R312 — the lane's own noise floor, measured on repeated identical draws

**Registered** 2026-12-14. R310 served one committed store twice (`49274217373`, `49276392671`) and the
two dispatches read opposite signs: `selection 0.00pp -> -5.00pp`, `net +12.50pp -> -10.00pp`, while the
memory-free `reference` arm flipped **9 of 40 tasks** (0.750 -> 0.875) with no treatment change. The
lane therefore does not know how large its run-to-run noise is, and every per-dispatch verdict is read
without that floor. R310's `poc-three-arm-r310.json` also reported `detectablePp = 19.81pp` at n=40.

This round buys the floor directly: **three identical dispatches** of the three-arm grid, same 40
official held-out retail tasks, same committed store `eval/stores/r309-retail.json` (digest
`8d3ae4e35b3e7645…`, 12 items, zero distillation on both memory arms), same seed 300, and an explicit
`temperature: 0` passed to the agent through `TAU_TEMPERATURE`. R312 instruments the dispatch so the
sampling configuration is recorded in every arm artefact (`tau2.sampling = {temperature, seed}`), and the
three reference-arm `poc-l4.json` documents are reduced by the new `eval:noise-floor` command into one
committed record `eval/results/poc-noise-floor.json` that stores every replicate's per-task rows and
recomputes its reading from them (`--check`).

## Prediction

- **One committed digest, three replicates, no distillation.** Every arm in every replicate restores
  `eval/stores/r309-retail.json` with digest
  `8d3ae4e35b3e76459bf212c9370ebf6281bb6e227f587e10d5656afb26288e25` (12 items); both memory arms carry
  `learning.rows = 0`, `learning.distilled = 0` and funnel `restored: 12 -> stored: 12 -> servable: 12`.
- **Every arm records `sampling = {temperature: 0, seed: 300}`.** The summary line carries it, the
  projection carries it, and the noise-floor command refuses to combine draws whose sampling differs.
- **The reading is reproducible from its own rows.** `poc-noise-floor.json` embeds each replicate's
  `per_task` rows and `eval:noise-floor --check` re-derives the same reading from the file alone.
- **Cost.** Three replicates × three arms × 40 tasks ≈ **3 × $0.27 ≈ $0.81 (≈ ¥5.8)**, inside the
  round's ¥10 allocation and the workflow's 120-task ceiling (¥40 round budget).
- **A deterministic floor is not assumed.** At provider default (R310) the reference arm flipped 9/40
  between dispatches; the registered question is whether `temperature: 0` + `seed: 300` pins it. The
  observation is the reading itself: per-pair flip counts, mean and max flip rate, mean and max
  |delta|, unanimity/split count, and majority pass rate.

## Refutation

- **Void** — any replicate distils (`rows > 0` or `distilled > 0`), restores a different digest, or
  carries a sampling block other than `{temperature: 0, seed: 300}`. The dispatch did not run this
  registration and its reading is not a draw of this experiment.
- **Pinned floor (max pair flip rate ≤ 2/40 and mean |delta| ≤ 2.5pp).** Temperature 0 pins the lane:
  the run-to-run swing is at or under the 5pp bar, R310's opposite-sign readings are attributable to the
  provider's default sampling, and `temperature: 0` becomes the lane default for every subsequent
  per-dispatch verdict, starting with the M8 matrix and the memory-layer comparison.
- **Unpinned floor (max pair flip rate ≥ 5/40).** Temperature 0 does not pin the provider: every
  per-dispatch three-arm verdict is under-powered at n=40 by construction, the lane's default reporting
  becomes majority over replicates (the noise-floor record's `majorityPassRate`), and no single
  dispatch may be graded HARM or BENEFIT without its flip count beside it.
- **Intermediate (3–4/40 flips).** Reported as measured; no default is adopted on this registration,
  and the next dispatch doubles the replicate count rather than changing the sampling controls.

## Cost

¥0 for the code (temperature plumbing, sampling projection, noise-floor module, CLI, tests, self-check).
The dispatch is three repeats of the three-arm grid, ≈ $0.81 (≈ ¥5.8), inside the round's ¥10 line.

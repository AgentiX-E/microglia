---
id: R314-replicate-aggregate
step: R314
opened: 2026-12-14
arms: memory
sample: 160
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

# R314 — averaging replicated grids before pairing: does the noise floor fall like 1/sqrt(R)?

**Registered** 2026-12-14. R312 measured the lane's run-to-run noise: three identical three-arm grids at
`temperature: 0`, seed 300 had the reference arm flip 8 of 40 tasks between two draws, mean |delta|
5.00pp, max 7.50pp, and a single grid's MDE of 15.7–19.8pp against a 5pp bar. R313 served the lane from
`CortexJournal` and still read all three contrasts `UNRESOLVED` — as R312 predicted. Buying one more
single grid does not shrink that floor; **averaging the same task over R replicated grids before pairing
the arms** does, if the draws are independent draws of the same task-level outcome.

R314 ships the mechanism and buys the measurement:

- `eval/replicate-aggregate.ts`: per-task rate `p_a(t)` over R grids; the contrast is the mean over tasks
  of `p_B(t) - p_A(t)`; the interval is a seeded percentile bootstrap over the 40 tasks; the p-value is
  the **exact two-sided sign-flip randomization** over the integer task differences (dynamic programming
  over at most 2^40 sign assignments, no Monte Carlo error); SE is the sample SD of the task-level
  differences over `sqrt(n)` and MDE is `POWER_Z * SE`; reported beside them are each replicate's own
  single-draw reading, `varianceGain` (mean single-draw SE squared over aggregate SE squared),
  `unpairedSePp` / `pairingGain` (independent-samples SE over paired SE), the majority-of-R estimator
  for odd R, and a `pairedVerdict` on the aggregate.
- `eval/bin/replicate-aggregate.ts`: reads either a directory laid out like the runner or a file prefix
  in `history/`, refuses mixed configurations (model / sampling / memory layer), embeds every grid's rows
  and metadata in the record, and `--check` recomputes the reading from the file alone.
- `host-arms.yml`: contract coverage gate and CLI smoke; the arms job runs the aggregate across
  `replicate-*` when replicates > 1; the restored-store ceiling is 160 tasks so four grids fit.

**Zero-cost retrospective already recorded** (`eval/results/poc-replicate-aggregate-r312.json`, the three
embedded R312 grids at R=3): aggregate MDE 8.56 / 8.16 / 7.33pp against mean single-draw 14.99 / 15.10 /
13.70pp (ratios 0.57 / 0.54 / 0.53), varianceGain 3.13 / 3.49 / 3.64, pairingGain 1.89 / 1.93 / 2.44;
deltas +5.00 / −1.67 / +3.33pp; majority-vote deltas +5.00 / −2.50 / +2.50pp with MDE 9.91 / 12.13 /
7.01pp — the majority vote is **not** uniformly narrower than the linear aggregate, which is why it is
registered as a secondary estimator and null at an even replicate count.

## Prediction

- **Configuration.** All four grids restore `eval/stores/r309-retail.json` (digest
  `8d3ae4e35b3e76459bf212c9370ebf6281bb6e227f587e10d5656afb26288e25`, 12 items, `rows 0`,
  `distilled 0`, funnel `12 -> 12 -> 12`) on both memory arms, record
  `memoryLayer = {kind: cortex, storage: SqliteStorage, admit: 0.5}` on held and memory and none on
  reference, and every one of the 12 documents records `sampling = {temperature: 0, seed: 300}` and
  model `deepseek/deepseek-flash`. The record's configuration is `cortex|SqliteStorage|0.5`.
- **Variance falls like 1/sqrt(R).** With R=4 the aggregate MDE of all three contrasts is at most **60%**
  of the mean single-draw MDE (predicted ratio 0.50 = 1/sqrt(4)), and `varianceGain` is at least **2.5**
  on all three contrasts.
- **Intervals narrow.** The aggregate CI half-width is at most **70%** of the mean single-draw half-width
  on all three contrasts.
- **Pairing removes task difficulty.** `pairingGain` is greater than 1 on at least two of the three
  contrasts (R312's retrospective read 1.89–2.44).
- **No verdict at R=4.** The aggregate MDE stays above the 5pp bar (predicted 8–10pp), so all three
  aggregate verdicts are `UNRESOLVED` and the majority estimator is `null` (even replicate count).
  Registered consequence: a 5pp-resolvable three-arm grid costs R around 10–16 replicates (about
  ¥18–29 at the measured $0.2523 per grid), which M8 must price explicitly rather than assume.
- **Cost.** Four grids at the measured $0.2523 per grid: about **$1.01 (≈ ¥7.3)**, inside the round's
  ¥10 allocation.

## Refutation

- **Void** — any grid misses the restored digest/count, the funnel `12 -> 12 -> 12`, the cortex layer
  record on both memory arms or the sampling block; the CLI refuses the grids as mixed configurations;
  or `--check` does not recompute the committed record from its rows. The dispatch did not run this
  registration.
- **Mechanism fails** — the aggregate `mdeRatio` exceeds **0.75** on two or more contrasts, or
  `varianceGain` is below **2.0** on two or more contrasts. Averaging replicated draws then does not
  deliver the sqrt(R) variance reduction (draws correlated within a task, or the contrast dominated by
  between-task heterogeneity), and the lane does not buy R around 10 for M8 on the strength of it; the
  next lever is a larger task pool or trial-level aggregation with a different design.
- **Partial** — the ratios land between the two branches (for example one contrast clears 0.60 and one
  does not, or varianceGain lands between 2.0 and 2.5). The measured gain is recorded as the lane's
  empirical factor and M8 re-prices its resolution with it rather than with 1/sqrt(R).
- **Pass** — the configuration holds, `mdeRatio` is at most 0.60 and `varianceGain` at least 2.5 on at
  least two contrasts with no contrast above 0.75, and the half-width ratio is at most 0.70 on at least
  two contrasts. Replicate aggregation is then the lane's registered reading for multi-replicate grids,
  every aggregate-plus-single-draw reading reports the measured MDE beside its delta, and the next step
  is to price the 5pp bar (R around 10–16 grids, ≈ ¥18–29) against the alternative levers before M8.

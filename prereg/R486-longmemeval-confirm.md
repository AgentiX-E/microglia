---
id: R486-longmemeval-confirm
step: R486
opened: 2026-12-30
arms: cortex-notes-window-stem-time,cortex-notes-window-stem-time-polarity
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R486 — one pre-registered contrast on LongMemEval-S: the window default against the polarity read

**Registered** 2026-12-30, before either arm is dispatched, on the reading R485 produced from the six
committed LongMemEval-S records (`poc-longmemeval-preflight-r485`: schema
`microglia.longmemeval-preflight/1`).

## The claim under test

The polarity read (`cortex-notes-window-stem-time-polarity`, R395) raises LongMemEval-S accuracy by
three points over the window default (`cortex-notes-window-stem-time`, R391): 21 gains and 6 losses
on the same 500 tasks, exact two-sided McNemar p = 0.005925, 95% interval [1.00, 4.25] pp. That pair
was the smallest of **15** contrasts across the six committed arms and does not survive the family
test (exchangeable permutation p = 0.10725, Bonferroni 0.088875). It is therefore a hypothesis, not
a result, and this round is the one contrast that can settle it.

## The design

- Two arms, both dispatched **fresh** through `.github/workflows/memory-lanes.yml` (`workflow_dispatch`)
  with `fixture=full`, `judge=true`, `concurrency=1`, `limit=0`, `offset=0`, `stride=1`,
  `deadline_min=200`, `model=deepseek-flash`, `read_policy=none`.
- Baseline: `memory_layer=cortex-notes-window-stem-time`, record
  `poc-memory-lane-full-lme-window-r486`, ceiling **1,100 calls / CNY 3.2**.
- Treatment: `memory_layer=cortex-notes-window-stem-time-polarity`, record
  `poc-memory-lane-full-lme-window-polarity-r486`, ceiling **1,100 calls / CNY 3.2**.
- Paired test: exact two-sided McNemar over the 500 tasks of the fresh pair, recomputed from the
  per-task correctness the two records carry. No item is dropped and no stratum is tested separately.
- Price: the identical pair cost CNY 5.3237 last time; this round's total ceiling is CNY 6.4.

## Prediction

- **The fresh pair reproduces the direction and lands at or below +3.0 pp.** R485's plug-in gives
  0.823 power at 3.0 pp and 0.486 at 2.0 pp; a reading above +4.5 pp would be a surprise worth a
  replication note, and a reading below +1.0 pp would be inside what the interval already allowed.
- **Both arms answer close to their committed accuracy** (0.772 and 0.802) with deterministic
  generation: a fresh baseline inside ±2.5 pp of 386/500 is the expected case.
- **The pair does not drift in cost**: the two records stay inside CNY 3.2 each, 1,100 calls each.

## Decision rule (fixed before the run)

- **Claim** the polarity read only if exact two-sided McNemar p is below 0.05 **and** delta is
  positive on the fresh pair. On that outcome the product default moves to the polarity read for
  this lane and the board row quotes the fresh pair, not R395.
- **Retire** the claim otherwise. A p at or above 0.05 or a non-positive delta ends the LongMemEval
  branch for the polarity read: no third run is bought, and R485's power table is cited as the
  reason (n = 500 resolves 2.91 pp at 80% power; a null means the effect is below that).

## Refutation

- **If the fresh baseline moves by more than 2.5 pp** from R391's 386/500, the dispatch is recorded as a
  drift finding, not a test of the polarity read: two runs of one arm that disagree by more than the
  interval's width cannot anchor a paired contrast.
- **If the fresh pair's discordance exceeds 0.10** (more than 50 disagreements), the run is reported as
  a variance finding rather than a verdict; the MDE the round was priced at (2.91 pp) assumed 0.054.
- **If either record fails its replay** (`--check` over stored replies), the round bought nothing and is
  recorded as R152b was: a green job that measured one arm without a readable one.
- **No stratum result is claimed in either direction.** The knowledge-update slice (78 tasks) is
  printed beside the whole-split result as a description; it was chosen after the committed gains were
  seen and cannot serve as a second test.

## Amendment (2026-12-31, after both arms were dispatched)

The header above was completed on 2026-12-31 to satisfy the machine-readable schema the repository
validates every registration against: `arms`, `sample` and `gates` were absent when the file was
published on 2026-12-30 and the push's CI failed the `prereg-pack` gate on the missing keys, and the
decision-rule bullet was reworded because the angle brackets around two comparisons were read as an
unfilled placeholder. The arms, the 500-task sample, the four LongMemEval verdicts and the decision
rule are the ones the text below already stated before the dispatch; nothing in the claim, the
prediction, the decision rule or the refutation changed. Both arms had run to completion on
2026-12-30 before this amendment was written.

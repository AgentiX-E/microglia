---
id: R496-longmemeval-budget-pair
step: R496
opened: 2026-12-31
arms: cortex-notes-window-stem-time,cortex-notes-window-stem-time-budget32k
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R496 — the LongMemEval-S budget arm bought once: doubled pack budget against a fresh baseline

**Registered** 2026-12-31, before either arm is dispatched, on the R494 write-form shadow
(`poc-longmemeval-write-shadow-r494`) and the R495 pricing record
(`poc-longmemeval-budget-arm-r495`).

## The claim under test

R494 replayed eight write-form configurations offline and found exactly one non-trivial recovery:
doubling the pack budget (`window-1600-budget32k`: the baseline preset with `limit` 16 → 32 and
`maxChars` 16,000 → 32,000) converted 12 of the baseline's 66 `truncated` tasks to `full`, gained
19 `full` tasks net (246 → 265) and projected **+1.72 pp** at a prompt ratio of 2.0608. R495 priced
that arm from the rate card's three token components: the budget arm's projected off-peak bill
spans **CNY 3.21–5.24** across the five observed cache regimes (median 4.59), the pair with a
fresh baseline is best CNY 4.29 / median **7.05** / worst 8.19, and the bound ceilings are
**CNY 5.40** for the arm, **CNY 3.10** for the baseline and **CNY 8.50** for the pair.

The question this round buys: **does the shadow's +1.72 pp survive contact with a real dispatch of
the budget arm against a fresh baseline on the same 500 tasks?** The shadow is lexical and offline;
the pair is paid and measured.

## The design

- Two arms, both dispatched **fresh** through `.github/workflows/memory-lanes.yml`
  (`workflow_dispatch`) with `fixture=full`, `judge=true`, `concurrency=1`, `limit=0`, `offset=0`,
  `stride=1`, `deadline_min=200`, `model=deepseek-flash`, `read_policy=none`, in the off-peak band
  (10:00–01:00 UTC; a dispatch started after 10:00 UTC bills every call off-peak).
- Baseline: `memory_layer=cortex-notes-window-stem-time`, record
  `poc-memory-lane-full-lme-window-r496`, ceiling **1,100 calls / CNY 3.10**.
- Treatment: `memory_layer=cortex-notes-window-stem-time-budget32k`, record
  `poc-memory-lane-full-lme-window-budget32k-r496`, ceiling **1,100 calls / CNY 5.40**.
- Paired test: exact two-sided McNemar over the 500 tasks of the fresh pair, recomputed from the
  per-task correctness the two records carry; no item is dropped and no stratum is tested.
- Mechanism read: the R493 token classifier is applied to both fresh records (same locus fixture,
  same `deriveLocusRows`) and the class transition table is reported beside the pair.
- Price: total ceiling **CNY 8.50** (arm 5.40 + baseline 3.10), expected median CNY 7.05.

## Prediction

- **Fresh baseline reproduces the committed baseline**: `correct` within ±2.5 pp of R486's
  394/500 (78.8%), and its class vector within contamination tolerance of the committed
  246 `full` / 66 `truncated` split.
- **The budget arm moves the pair in the shadow's direction by about +1.72 pp**: delta positive,
  point estimate at or below **+3.0 pp**; a reading above +4.5 pp is a surprise worth a
  replication note.
- **The mechanism is the one the shadow named**: the arm converts at least 6 of the baseline's
  `truncated` tasks to `full` and gains at least 5 `full` tasks net (shadow predicted 12 of 66 and
  +19 net).
- **The price holds**: each arm stays inside its ceiling, the pair inside CNY 8.50, both records
  detect the off-peak band, and both replay clean from their stored replies.

## Decision rule (fixed before the run)

- **Claim** the budget arm for this lane only if exact two-sided McNemar p is below 0.05 **and**
  delta is positive on the fresh pair. On that outcome the product default moves to the budget
  preset for this lane and the board row quotes the fresh pair.
- **Retire** the claim otherwise: a p at or above 0.05 or a non-positive delta ends the budget-arm
  branch with no third run.
- The class transition table is descriptive; a transition that contradicts the shadow (for
  example full gains below 5 with a significant positive delta) is reported as a mechanism
  mismatch, not suppressed.

## Refutation

- **If the fresh baseline moves by more than 2.5 pp** from R486's 394/500, the dispatch is
  recorded as a drift finding, not a test of the budget arm.
- **If the fresh pair's discordance exceeds 0.15** (more than 75 disagreements), the run is
  reported as a variance finding rather than a verdict.
- **If either record fails its replay** (`--check` over stored replies) or stops before `completed`
  at a ceiling, the round bought nothing and is recorded as an incomplete dispatch.
- **If the class transition does not move** (no more than one `truncated` task becomes `full`),
  the shadow's mechanism is refuted even if the aggregate delta happens to be positive.

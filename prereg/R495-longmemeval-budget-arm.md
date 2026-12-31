---
id: R495-longmemeval-budget-arm
step: R495
opened: 2026-12-31
arms: cortex-notes-window-stem-time,cortex-notes-window-stem-time-budget32k
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R495 — the budget arm priced from token components: the cache regime, not the band, sets the bill

**Registered** 2026-12-31 against the five committed LongMemEval-S records of the 14.8–15.5k-character
window family (R391, R395, R397, R410, R486), the R494 write-form shadow record and the committed
rate card. Zero calls, CNY 0.

## The claim under test

R494 measured that the only write-form configuration that recovers truncated facts is a doubled pack
budget (`window-1600-budget32k`: window 1,600, limit 32, budget 32,000), recovering 12 of 66
truncated tasks for a net +19 `full` tasks and a projected +1.72 pp, and priced the arm by scaling
the R486 baseline bill by the prompt ratio 2.0608: arm **CNY 4.46**, pair **CNY 6.63**.

That scaling treats the bill as one number proportional to the prompt. It is not: a `deepseek-flash`
bill is three priced components — uncached prompt tokens at the miss rate, cached prompt tokens at
the hit rate (fifty times cheaper), completion tokens at the out rate — and the five committed runs
of the same ~15k-character window family carry the same prompt size while their cache-hit share
spans **0.41% to 86.34%**. If cache hits are supplied by the provider's prefix cache rather than by
the pack, then a longer pack adds *miss* tokens at the expensive rate and a proportional scaling
understates the bill. If the pack itself is cached, the bill scales.

The question this round settles, with no model call:

1. Does the committed rate card reproduce every committed run's recorded `usd` exactly from its
   `(prompt - cached, cached, completion)` components, and which band was each run billed in?
2. Under the five observed cache regimes, what is the budget arm's projected bill at both bands, and
   does the proportional R494 price (CNY 4.46) cover the worst of them?
3. What ceiling and which dispatch window make the next paid pair (`budget arm` + a fresh baseline,
   dispatched together) both bounded and cheapest?

> The bill of a run of this family is set mainly by the provider's cache-hit regime, not by the
> peak/off-peak band: five committed runs of the same prompt size billed CNY 1.13 to 2.95 at
> off-peak, a 2.6× spread that exceeds the band's own factor of two. The budget arm's projected
> off-peak bill across those regimes spans CNY 3.21 to 5.24, so R494's CNY 4.46 sits inside the
> range and does not cover the worst regime; the ceiling must be set from the worst regime
> (CNY 5.40 for the arm) and the dispatch must be scheduled off-peak.

## What is measured (zero calls, CNY 0)

**Candidate arm.** `cortex-notes-window-stem-time-budget32k`: the R486 baseline preset
`cortex-notes-window-stem-time` (window granularity, 1,600-character windows, Porter stemming,
relative time normalized at ingestion, memory-only evidence) with exactly two fields changed:
`limit` 16 → 32 and `maxChars` 16,000 → 32,000.

**Inputs.** For each of the five committed 500-task runs: mean rendered pack characters,
`promptTokens`, `cachedTokens`, `completionTokens`, and the recorded `usd`. From the R494 record:
prompt ratio 2.0608, recovered truncated tasks 12 of 66, net +19 `full`, projected +1.72 pp,
projected arm price CNY 4.46 and baseline CNY 2.1665.

**Per run:**

- `band`: `peak` or `off_peak` if that band's rate-card bill equals the recorded `usd` within
  1e-4 USD, else undetected;
- the run's cache-hit share `cachedTokens / promptTokens`.

**Projections of the budget arm**, per regime and per band, under two cache assumptions:

- **cache fixed** — the budget arm's `promptTokens` scale by the prompt ratio while `cachedTokens`
  and `completionTokens` stay at the run's observed values (cache hits come from the fixed
  instruction prefix);
- **cache scaled** — `cachedTokens` scale with the prompt as well (the pack is cached too).

**Pair and ceiling.** The pair is the budget arm plus a fresh baseline dispatched in the same
window. Per-call worst-case bound: the committed `worstCaseCallCny` of the arm's mean pack
characters plus a 1,024-character question-and-instruction allowance at the answer token cap
(4,096). Ceiling = worst observed off-peak projection + that per-call bound, rounded up to CNY 0.1.
Expected pair bill = sum of the per-regime medians; best and worst = sums of the per-regime minima
and maxima; price per expected point = expected pair bill / projected +1.72 pp.

## Prediction

- **`billsReproduce`**: all five committed runs' recorded `usd` equal the rate-card bill at their
  detected band within 1e-4 USD, and every run's band is detected.
- **`cacheSwampsBand`**: the five off-peak baseline bills span more than 2× (the band's own factor).
- **`specExecutable`**: the candidate preset is registered in `CORTEX_ARM_PRESETS` and its fields
  equal the baseline's except `limit` and `maxChars`.
- **`r494CoversWorst`**: the R494 arm price (CNY 4.46) is at least the worst off-peak fixed-cache
  projection. Predicted **false**: R494 covers the typical regime, not the worst one.
- **`ceilingCoversWorst`**: the proposed arm ceiling also covers the worst **peak** fixed-cache
  projection plus the per-call bound, i.e. a dispatch that lands in a peak window still completes.
  Predicted **false**: the ceiling is an off-peak budget, so a peak dispatch stops at the cost
  ceiling instead of completing, and the record reports the headroom over the off-peak worst case.
- **`dispatchRecommended` is always false in R495**: the pair is specified and priced here, and is
  bought only after the user names the ceiling.

## Decision rule (fixed before the record is built)

- `billsReproduce` = every run detects one band and `|recorded usd - bill(usage, band)| <= 1e-4`.
- `cacheSwampsBand` = `max(off-peak baseline bills) / min(off-peak baseline bills) > 2`.
- `specExecutable` = `cortexArmPresetOf(candidate)` equals the candidate spec and differs from the
  baseline preset in exactly `limit` and `maxChars`.
- `r494WithinRange` = the R494 arm price lies in `[min, max]` of the off-peak fixed-cache
  projections; `r494CoversWorst` = it is `>= max`.
- `ceilingCoversWorst` = `ceiling(budget arm) >= max(peak fixed-cache projection) + perCallWorst`;
  `headroomCny` = `ceiling(budget arm) - (max(off-peak fixed-cache projection) + perCallWorst)`.
- `dispatchRecommended = false` whatever the flags say; the record reports the ceiling and the
  dispatch inputs so the user can confirm or refuse them.

## Refutation

- **If `billsReproduce` fails**, the rate card does not price these records and no projection from it
  may be quoted; the ceiling falls back to the peak-rate character bound.
- **If `cacheSwampsBand` fails** (the off-peak bills of the five runs lie within 2×), the cache regime
  does not dominate the band and R494's proportional price stands as written.
- **If `r494CoversWorst` holds**, the R494 price is already a safe ceiling and the next request needs
  no correction.
- **If `specExecutable` fails**, the candidate cannot be dispatched by name; the preset row is added
  before the request, not after.

## Amendment (2026-12-31)

The component-wise bill was first recomputed from the five committed records to confirm that the
rate card reproduces them before this document fixed the gates. The figures of this round are
therefore descriptive, no threshold may be moved after the fact, and no outcome authorises a
purchase.

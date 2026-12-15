---
id: R319-bird-dev-bill
step: R319
opened: 2026-12-15
arms: none
sample: 1534
split: dev
gates: V1,V2,V3,V4,V5,V6,V7,V8,V12,V32,V44,V48,V77
---

# R319 — a full BIRD dev cell whose bill can be audited

**Registered** 2026-12-15 **before dispatch**. The public matrix names one cost gap,
`gap/bird-full-dev`: `eval/results/poc-sota-bird-dev.json` holds a 1,534-question cross-fit on
`deepseek-chat` with paired intervals, but it was written before the lane recorded token usage. Its
per-case `tokens` field is a single total per reply, so prompt, cached prompt and completion tokens
cannot be reconstructed, and a bill invented from one number would be an estimate wearing the label
of a measurement. This round re-runs that cell on the current lane, which records `usage` (prompt,
cached, completion, reasoning tokens, cache hit rate, USD and rate card), and closes the gap with a
bill that can be recomputed from the artefact.

## Prediction

- **P1 — population.** All 1,534 dev questions are evaluated exactly once, each by a memory that
  never learned from it (V2), across 5 folds and 11 databases, with parse rate ≥ 99% and execution
  rate ≥ 98% (V3, V1 instrument shape).
- **P2 — instrument.** Every emitted blocking gate passes; gold execution is 100% (V4); statement
  deadlines stay under 1% (V48); domain accounting reconciles (V44) and every bought arm has a row
  (V77).
- **P3 — bill.** The artefact carries a `usage` block with `prompt_tokens`, `cached_tokens`,
  `completion_tokens`, `reasoning_tokens`, `cache_hit_rate` and `usd`, with `usd` > 0 and below
  **USD 2.00** (about CNY 14 at 7.2). The run uses at most 12,000 calls and stays inside the
  dispatch's ceiling.
- **P4 — reading.** The paired delta of `full` against `none` is reported with a 95% McNemar
  interval and minimum detectable effect. No confirmatory accuracy claim is made beyond recording
  the interval: the published cell on this split is −1.37pp [−2.74, 0.00], and a re-measurement on
  `deepseek-flash` with the current lane is allowed to differ; the point of the run is a
  cost-complete lane row, not a replication of a different model's point estimate.

## Refutation

- If any blocking gate fails, the artefact is not published into the public matrix as a lane row;
  the gap stays open and the failure is read as an instrument defect, not as a reading.
- If the artefact carries no `usage` block, or `usd` is zero, the run does not close
  `gap/bird-full-dev` (the gap is about a reconstructible bill, not about the number of rows).
- If the cost exceeds the registered **USD 2.00** ceiling, the run is recorded as over budget and
  the dispatch settings are reviewed before any further full-dev dispatch; the artefact's own
  `usage.usd` is the authority, not the forecast.
- If the population is truncated (fewer than 1,534 evaluated rows or a partial record), the reading
  is a partial run and no lane row is added.

## Readback

Pending dispatch. The readback records the artefact name, the exact `usage` block, the paired
interval, the emitted gates and the call count.

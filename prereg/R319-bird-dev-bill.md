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

## Readback — 2026-12-15, run 49471373835, `null`

1,534 dev questions, 5 folds, 11 databases, 5,173 calls, 0 call failures, USD 0.4603 (CNY 3.3130 at
7.2), 71.21% prompt-cache hit, all 13 gates pass. The artefact is
`eval/results/poc-sota-bird-dev-R319-bird-dev-bill.json`.

| arm | accuracy | Δ vs `none` [95%] | p | gained / lost |
|---|---|---|---|---|
| `none` | 55.28% | — | — | — |
| `full` | 55.08% | **−0.20pp [−1.83, +1.43]** | 0.876 | 81 / 84 |

**P1–P4 all held.** P1: 1,534/1,534 evaluated once by a memory that never learned from them, parse
100.00%, exec 99.22%. P2: every blocking gate passed; gold execution 100%; 0 statement deadlines;
domain accounting reconciles; 1/1 bought arm reported. P3: `usage` carries prompt 5,128,461, cached
3,651,977, completion 379,714, reasoning 0, USD 0.4603 — under the registered USD 2.00 ceiling and
5,173 calls under the 12,000 ceiling. P4: the contrast is recorded with its interval and MDE
2.35pp; no confirmatory accuracy claim is made, and the readback is a `resolved-null`
(`|delta| < MDE`, MDE ≤ 5pp). This closes `gap/bird-full-dev` in the public matrix: a full 1,534-row
BIRD dev cell whose bill can be recomputed from the artefact.

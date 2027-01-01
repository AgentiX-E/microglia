---
id: R514-longmemeval-selective-index
step: R514
opened: 2027-01-01
arms: cortex-notes-extract-session-stem-time-budget48k-selective
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R514 — can a selective write-side fact index fit the arm ceiling and still clear the recovery gate?

**Registered** 2027-01-01, zero calls, before the fixture is derived and the record built, on the
released LongMemEval-S fixture (sha256 `fbad039f…`), the R493 fact-locus fixture
(`eval/fixtures/longmemeval-fact-locus.json`), the R506 extract-pilot record
(`eval/results/poc-longmemeval-extract-pilot-r506.json`, 22 tasks, 8 recovered, CNY 3.6850) and the
R505 pricing ledger (`poc-longmemeval-write-index-r505`, unselective session index CNY 98.6544).

## The claim under test

R506 bought one extraction call per session on the 22 coverage misses of the claimed 48k arm
(1,006 calls, CNY 3.6142 for extraction, 8 of 22 recovered) and returned `proceed`: the mechanism
works on those tasks, and the next design must fit the CNY 6 arm ceiling on the full 500-task
split. R505 priced the unselective index at CNY 98.6544 (16.44x the ceiling) because every session
of every task is read. A selective index pays extraction only on the sessions a selector keeps.

Two selectors are priced here at zero calls:

- **Query-time top-k.** For each task, rank the task's haystack sessions by a deterministic lexical
  score (the number of distinct question content tokens present in the session text, ties broken by
  haystack order) and extract only the top k sessions for k = 1 to 5. This is the query-time form:
  the question chooses the sessions.
- **Ingest-side over-window.** For each task, extract only sessions whose raw text exceeds the
  1,600-character window the lane cuts at, which is the population truncation can have harmed. This
  is the write-time form: no question is available, the selector is a length test.

## What is measured

- **Population.** All 500 tasks of the released split, with the 22 R502 coverage misses and the 8
  R506 recoveries marked. Each task's rows are the number of sessions, the summed raw characters of
  its top-k sessions for k = 1 to 5, the 1-based lexical rank of its official answer session
  (`ansRank`) and of the first session carrying a gold token from R493 (`tokRank`), both null when
  no such session exists or none is ranked in the haystack.
- **Coverage.** For each k, how many of the 500 tasks and of the 22 misses have a gold evidence
  session in the top k (`ansRank <= k` or `tokRank <= k`, called covered), and how many of the 8
  R506 recoveries are covered. A recovery can only count if its task is covered, so covered
  recoveries at k is an upper bound on what a top-k run could recover, and `8 x 0.2 pp = 1.6 pp`
  remains the gate.
- **Price.** Extraction call count `500 x k`, prompt tokens `ceil(chars / 4) + 120 x calls` and
  output tokens `256 x calls` (the R505 planning constants), priced at the committed deepseek-flash
  off-peak row with the fixed 7.2 conversion; and a measured anchor `calls x unit`, where `unit`
  is the R506 extraction cost per call (CNY 3.6142 / 1,006 = CNY 0.003593). The ceiling is CNY 6
  of mechanism spend per arm (R505 gate).
- **Gate.** A selector qualifies iff some k that fits the ceiling covers at least 8 of the 8
  recoveries; otherwise the outcome is `retire` and no paid arm is registered.

A probe over the full fixture was run before this registration to fix the selector's operational
definition; the thresholds and the decision rule below were written before the fixture was derived
and the committed record built.

## Prediction

- **The gate is unreachable at any affordable k.** Lexical overlap ranks the gold session first
  for most tasks but fails on numeric and multi-session questions, so at least one of the 8
  recoveries will sit beyond rank 5 and the covered count will stall below 8 at every k.
- **Only k = 1 and k = 2 fit the ceiling.** The planning bill should fit CNY 6 at k = 1 and k = 2
  and exceed it at k = 3; the best affordable k covers at most 6 recoveries (1.2 pp).
- **Recall of the selector is weak.** At k = 2 the answer-session recall over 500 tasks should stay
  under 85%: a selector that misses one gold session in six cannot carry a write-side index.
- **Ingest-side selection is no cheaper.** More than 95% of sessions are longer than the
  1,600-character window, so the over-window selector keeps nearly every session and prices at more
  than 15x the ceiling.
- **Outcome.** `retire`: the selective write-side index closes on this lane at the CNY 6 ceiling,
  and the remaining gap must be sought in read-side comprehension errors or a retrieval signal
  that is not lexical, not in a cheaper extraction set.

## Decision rule (fixed before the record is built)

- The record is **built** iff the fixture validates: 500 rows, 22 miss rows, 8 recovered rows, all
  rank fields either null or a positive integer.
- A top-k row is **affordable** iff its planning CNY (`planningCny`) is at or below the CNY 6 arm
  ceiling. The **best affordable k** is the affordable k with the most covered recoveries, ties
  broken by the smaller k.
- The outcome is **`proceed`** iff some affordable k covers at least 8 recoveries; otherwise
  **`retire`**. `gateK` is the smallest k whose covered recoveries reach 8 (or null when no k in
  the stored 1..5 table does, in which case `gateK` is computed from the rows as the largest
  per-recovery min rank and `gateKCalls = 500 x gateK` is reported with the measured anchor only).
- `dispatchRecommended` is always false: this is a zero-call ledger and it buys nothing.

## Refutation

- **Selector refuted.** If the top-k selector's answer-session recall at k = 2 exceeds 95%, the
  claim that lexical selection cannot carry a write-side index would be refuted.
- **Price refuted.** If the planning bill at k = 2 exceeds CNY 6 while the measured anchor bill is
  below it, the claim that the planning constants bound the price conservatively would need the
  constants re-derived before any purchase.
- **Gate refuted.** If an affordable k covers 8 or more recoveries, the outcome would be `proceed`
  and the claim that the gate is unreachable at the ceiling would be refuted.
- **Replay.** If any recorded number is not recomputable from the stored fixture, or the replay
  refuses the record, every number in it is refuted.

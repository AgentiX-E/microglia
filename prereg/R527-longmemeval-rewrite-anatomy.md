---
id: R527-longmemeval-rewrite-anatomy
step: R527
opened: 2027-01-02
arms: cortex-notes-rewrite-top2-extract-stem-time
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R527 — why did the top-2 extracted notes lose 27.6 pp, and which write-side exit is left?

**Registered** 2027-01-02, zero calls, before the anatomy record is built, on the committed R526
rewrite-arm record (`poc-longmemeval-rewrite-arm-r526`, 302/500 = 60.4%), the committed R500 48k
record (`poc-memory-lane-full-lme-window-budget48k-r500`, 440/500 = 88.0%), the committed R493
locus fixture (`eval/fixtures/longmemeval-fact-locus.json`), and the released LongMemEval-S split
(sha256 `fbad039f...`).

## The question

R526 paired the rewrite-selector top-2 extraction arm against the claimed R500 48k board and
retired it: 12 gains, 150 losses, net -138, exact McNemar p 0. Its own selector instrument still
covered 20 of the 22 R514 coverage misses and all 8 recoveries, so the loss did not come from the
rewrite or the ranking. This round attributes every one of the 150 paired losses on committed
data alone, measures how much of the selected sessions' raw evidence reached the notes pack, and
shadows the two exits the diagnosis leaves open: **select-only verbatim evidence** (ingest the
top-2 selected sessions through cortex's window ingestion and read the claimed 48k side, no
extraction call) and **assistant-preserving extraction** (the upper bound from the raw sessions).

## What is measured (fixed before the build)

- **Loss funnel.** Each of the 150 paired losses (R500 correct, R526 wrong) falls in exactly one
  class: `selection-miss` (no gold answer session among the top-2 selected), `no-raw-token` (gold
  selected, no answer content token in the selected sessions' raw statements), `write-dropped`
  (tokens present in the raw statements, absent from the R526 pack) or `reader-miss` (tokens in
  the pack, answer wrong). Token overlap is `contentTokens` of the gold answer against
  `contentTokens` of the text, the same content-token form R521 used.
- **Speaker role.** For the gold-selected losses only: answer tokens present in user turns,
  assistant turns, both or neither of the selected raw sessions.
- **Compression.** Mean characters of the selected raw sessions, of the R526 notes pack, of the
  committed R500 pack and of the verbatim shadow pack; the notes pack and verbatim pack shares of
  the selected raw characters.
- **Top-2 branch oracle.** The highest number of tasks the rewrite-selector top-2 branch could get
  right if every write-side and read-side step on the selected sessions were perfect:
  `treatment correct + wrong tasks whose gold session was selected`. Tasks wrong with the gold
  session unselected are unfixable inside the branch.
- **Verbatim shadow.** Replay the selected top-2 sessions through cortex's window-1600 ingestion
  and the claimed 48k read side offline (no model, no embedder). Compare its answer-token
  coverage with the committed R500 pack and the committed R526 pack on the same 500 tasks,
  including the paired split on baseline-correct and baseline-wrong tasks. **Gate:** a paid
  verbatim arm is recommended only if its full-coverage count is at least the baseline's plus 8
  (the registered +1.5 pp net gate on 500 tasks) and its mean pack is no larger than the baseline
  pack.
- **Assistant-preserving ceiling.** For the R526-wrong tasks whose gold session was selected,
  count those with answer tokens in assistant turns of the selected sessions; the best case is
  `treatment correct + that count`, compared with the claim gate 448 (baseline 440 + 8).
  **Gate:** a paid assistant-preserving extraction arm is recommended only if the best case
  reaches 448.
- **Price.** The verbatim arm prices 3 calls per task (rewrite, answer, judge): 1,500 calls at the
  committed R526 per-call rewrite and judge usage, 4 characters per prompt token and zero cache
  credit. Zero model calls are made in this round; CNY 0.

## Prediction

- **P1 (the funnel is dominated by the write side).** Of the 150 losses, `selection-miss` is
  between 15 and 30, `write-dropped` between 40 and 70, `no-raw-token` between 20 and 40, and
  `reader-miss` between 30 and 60.
- **P2 (assistant content carries many losses).** Among the gold-selected losses, at least half
  carry answer tokens in assistant turns (`assistantOnly + bothRoles` at least 64 of 127), and
  `assistantOnly` is at least 20.
- **P3 (the verbatim shadow fails the net gate).** Verbatim full-coverage count is below the
  baseline full-coverage count by at least 8 tasks (net full negative by the gate margin), while
  its mean pack is smaller than the baseline 46k pack.
- **P4 (assistant-preserving extraction cannot reach the gate on paper).** The best-case ceiling
  is below 448 by at least 10 tasks.
- **P5 (outcome and price).** `outcome = retire-both`, zero paid arm is recommended, and the
  verbatim upper-bound planning bill is between CNY 3.50 and CNY 4.50.

## Decision rule

- `outcome = incomplete` if the loss classes do not sum to the loss count or the branch oracle and
  unfixable count do not sum to 500.
- Otherwise `outcome = dispatch-verbatim` when the verbatim gate passes, else
  `dispatch-assistant-extraction` when the assistant ceiling gate passes, else `retire-both`.
- `retire-both` closes the top-2 extraction and top-2 verbatim branches on committed data with
  no model call and returns the next round to the claimed R500 48k arm and its 60 residual errors.

## Refutation

- P1 fails if any of the four loss classes falls outside its registered band.
- P2 fails if assistant-bearing gold-selected losses are fewer than 64 or assistant-only losses
  are fewer than 20.
- P3 fails if the verbatim replay reaches the baseline full-token count within 8 tasks and is no
  larger than the baseline pack.
- P4 fails if the assistant ceiling reaches 448.
- P5 fails if the price falls outside CNY 3.50 to CNY 4.50 or the outcome is not `retire-both`.
- Every failure is reported as a refuted prediction in the round report, not edited out.

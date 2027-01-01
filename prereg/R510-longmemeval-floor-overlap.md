---
id: R510-longmemeval-floor-overlap
step: R510
opened: 2027-01-01
arms: cortex-notes-window-stem-time-budget48k
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R510 — how much of each R502 mechanism candidate still has targets above the family floor?

**Registered** 2027-01-01, zero calls, before the ledger is built, on the committed R509 consensus
fixture (`eval/fixtures/longmemeval-consensus-floor.json`, sha256 `97d06a13…`, 500 rows with the
fourteen-arm correctness vector and the R502 ledger class and reason) and its record
(`poc-longmemeval-consensus-floor-r509`, oracle 456/500 = 91.20 pp, floor 44, flippable 16).

## The claim under test

R502 scored three mechanism candidates over the claimed 48k arm's 60 misses by their **ceiling over
the claimed arm**: `read-rehearsal` 29 targets / 5.8 pp, `write-fact-index` 22 / 4.4 pp and
`abstention-policy` 9 / 1.8 pp. R509 then measured the committed family: 44 of those 60 misses are
solved by **no** arm and 16 are solved by a sibling arm. A candidate whose targets a sibling read
form already solves cannot add that part over the family oracle; its incremental ceiling is only the
structural slice of its targets. This round splits each candidate's targets into structural and
flippable and gates on the structural count (≥ 8 tasks = 1.6 pp).

## What is measured

- **Population.** All 500 R509 fixture rows; a target is a claimed-arm miss (correct[claimed] = false)
  inside the R502 predicate of that candidate: `read-rehearsal` = class `full` or reason `tokenless`;
  `write-fact-index` = class in `{truncated, unretGold, unretOther, numeric}`; `abstention-policy` =
  reason in `{abstention, preference}`.
- **Statistics.** Per candidate: `targeted`, `structural` (solvedBy = 0), `flippable` (solvedBy > 0),
  `ceilingPp` (targeted / 500), `incrementalPp` (structural / 500), `qualifies` (targeted ≥ 8),
  `incrementalQualifies` (structural ≥ 8). The verdict names the largest structural count, whether any
  candidate clears the incremental gate, and `dispatchRecommended` is always false.
- **Ceiling.** Zero HTTP calls, CNY 0. Offline readback of the committed R509 fixture only.

## Prediction

- **`read-rehearsal` keeps 20 structural of 29 targets** (4.00 pp incremental, 4.00 pp already
  flippable): its targets include the R502 comprehension rows (class `full`) and the tokenless counts,
  neither of which a sibling arm solves.
- **`write-fact-index` keeps 20 structural of 22 targets** (4.00 pp incremental, only 2 flippable):
  the truncated and numeric coverage rows are the least answered by any committed read form.
- **`abstention-policy` keeps only 4 structural of 9 targets** (0.80 pp incremental, 5 flippable):
  more than half of its targets are solved by a sibling arm, so its paid read-side self-check pilot
  (R508) can add at most 0.80 pp over the family oracle even if it worked perfectly, and it fails the
  8-structural-target gate.
- **Decision consequence.** The family oracle already covers the flippable portion of every
  candidate; the two big candidates still clear the incremental gate at 4.00 pp each, so the next
  levers remain the write-side extraction (R506) and a comprehension-side mechanism, not a refusal
  policy.

## Decision rule (fixed before the record is built)

- The record is **built** iff it rebuilds byte for byte from the committed R509 fixture and record.
- `incrementalQualifies` is fixed at structural ≥ 8 tasks; no threshold is moved after seeing the
  counts. `dispatchRecommended` stays false in every case.
- No accuracy is claimed: the ledger is a task-count ceiling decomposition over one committed family.

## Refutation

- **Ceiling refuted.** If any candidate's incremental ceiling reached or exceeded its own R502
  ceiling over the claimed arm, the decomposition would have added nothing and the claim that the
  flippable slice is real would be refuted.
- **Gate refuted.** If `abstention-policy` cleared the 8-structural-target gate, the claim that its
  incremental ceiling is negligible against the family oracle would be refuted.
- **Provenance gate.** If any predicate reads anything other than the R509 fixture's class, reason
  and correctness vector, the ledger is refuted.
- **Replay.** If any recorded number is not recomputable from the stored fixture, or the replay
  refuses the record, every number in it is refuted.

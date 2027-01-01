---
id: R509-longmemeval-consensus-floor
step: R509
opened: 2027-01-01
arms: cortex-notes-window-stem-time-budget48k
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R509 — how much of the claimed 48k arm's residual does the committed arm family already solve?

**Registered** 2027-01-01, zero calls, before the ledger is built, on the fourteen committed 500-task
LongMemEval-S records (one model `deepseek-flash`, one judge `true`, identical generation caps) and
the committed R502 residual ledger (`eval/fixtures/longmemeval-residual-ledger.json`, sha256
`c693c0a6…`), whose treatment arm is the claimed 48k record
(`poc-memory-lane-full-lme-window-budget48k-r500`, 440/500 = 88.0%), whose judge runs the R499
thinking-off repair.

## The claim under test

R502 split the claimed 48k arm's 60 misses into comprehension (19), coverage (22) and excluded (19)
and scored three mechanisms over them. R503 retired read-side rehearsal at p = 0.003327, R505 priced
the write-side fact index and R506/R508 are the two paid pilots in flight. What no round has yet
measured is what the **committed family itself** already contains: fourteen 500-task arms share one
released fixture, one model and one judge, and differ only in how the same history is chunked,
packed and read. This round asks three questions of that family at zero cost:

1. How many tasks does **no** committed arm solve — the structural floor of this family?
2. What is the **family oracle** (the per-task maximum over the family), and is it far enough below
   95 pp that read-form selection alone cannot reach the goal?
3. Of the claimed 48k arm's 60 misses, how many are **flippable** (solved by at least one sibling
   arm) and how many are structural?

## What is measured

- **Population.** All 500 released tasks of the released fixture (sha256 `fbad039f…`), one row per
  task, with the correctness vector over the fourteen committed arms
  (`polarity-validity-r410`, `r384`, `window-budget32k-r496`, `window-budget32k-r500`,
  `window-budget48k-r500`, `window-hybrid-pre32-polarity-r407`, `window-hybrid-pre32-r394`,
  `window-polarity-r395`, `window-polarity-r486`, `window-polarity-tail-r397`, `window-r391`,
  `window-r486`, `window-r496`, `window-rehearsal-r503`).
- **Labels.** The R502 ledger's `reason` (`answerable`, `tokenless`, `abstention`, `preference`) and
  the treatment arm's `taskClass` (`full`, `truncated`, `numeric`, `unretGold`, `unretOther`,
  `computed`, `unscored`).
- **Statistics.** `solvedBy` is the number of arms correct on a task; the family oracle is
  `solvedBy > 0`; the structural floor is `solvedBy = 0`; per arm the record reports `correct`,
  `accuracyPp`, `missedUnion` (union tasks it misses) and `uniqueHits` (tasks only it solves).
  For the claimed arm: `misses = 500 - correct`, `structural = misses ∩ floor`, `flippable =
  misses - structural`, split by class and reason.
- **Gates (fixed before the record is built).** `floorHolds` iff structural floor ≥ 30 tasks;
  `flippableHolds` iff flippable ≥ 8 tasks; `oracleBelowGate` iff family oracle < 95 pp.
  `dispatchRecommended` is always false: a per-task oracle is not an arm and this ledger never
  authorises a purchase.
- **Ceiling.** Zero HTTP calls, CNY 0. Offline replay only; the record is never a leaderboard cell.

## Prediction

- **The structural floor is large.** At least 30 of 500 tasks (≥ 6.0 pp) are solved by none of the
  fourteen arms; the R497 census already found classes (`numeric` 42 tasks at 52% accuracy,
  `unretGold` 9 at 0%) whose answers are computed or absent from every pack. The predicted floor is
  ~40 tasks, concentrated in the comprehension and unscored classes rather than in retrieval
  (`unretGold`).
- **The family oracle stays below 95 pp.** Predicted union ~456/500 = 91.2 pp, i.e. 8–9 pp short of
  the 95 pp line, so no read-form selection over this family can reach the goal.
- **The claimed arm's residual is mostly structural.** Of its 60 misses about 44 are solved by no
  arm and about 16 are flippable; the flippable slice is dominated by `unscored` (abstention,
  preference, rubric-scored) rows that one sibling arm happens to answer.
- **No single arm approaches the oracle.** The claimed 48k arm is the best arm at 440/500; no arm
  exceeds it, and `uniqueHits` is non-zero only for a handful of arms, so the oracle is a strict
  upper bound that a single read form cannot realise.
- **Decision consequence.** If the gates hold, the next lever after R506/R508 must change what is
  written (structured facts) or how a task is decided (self-check), not which read form is used.

## Decision rule (fixed before the record is built)

- The record is **built** iff the 500-row fixture is derived from the fourteen committed records and
  the R502 ledger and replays byte for byte; otherwise nothing is recorded.
- With the ledger built, `floorHolds`, `flippableHolds` and `oracleBelowGate` are read as fixed
  boolean verdicts; no threshold is moved after seeing the numbers.
- `dispatchRecommended` stays false in every case; a positive flippable verdict names the ceiling
  of read-form selection (a per-task oracle), not a purchase.
- No accuracy is claimed for any single arm beyond its own committed record; the oracle is a ceiling.

## Refutation

- **Floor refuted.** If fewer than 30 tasks are solved by no arm, then the claimed arm's residual is
  mostly read-form variability and the claim that the floor is structural is refuted.
- **Flippable refuted.** If fewer than 8 of the claimed arm's misses are solved by a sibling arm,
  then sibling read forms offer no headroom on this lane and the flippable claim is refuted.
- **Oracle refuted.** If the family oracle reaches or exceeds 95 pp, then read-form selection alone
  could in principle reach the target and the claim that it cannot is refuted.
- **Provenance gate.** If any row's class, reason or correctness vector reads anything other than the
  fourteen committed records and the R502 ledger — a fresh model call, an edited verdict or a
  hand-label — the ledger is refuted.
- **Replay.** If any recorded number is not recomputable from the stored fixture, or the replay
  refuses the record, every number in it is refuted.

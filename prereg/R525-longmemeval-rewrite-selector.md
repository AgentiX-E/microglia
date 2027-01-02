---
id: R525-longmemeval-rewrite-selector
step: R525
opened: 2027-01-02
arms: rewrite-selector-topk-priced
sample: 500
gates: ceilingRespected,planComplete,promptsHashed
---

# R525 — does the R524 rewrite selector fit the CNY 6 arm ceiling on the 500-task split?

**Registered** 2027-01-02, before the paid dispatch is sent, on the released LongMemEval-S split
(sha256 `fbad039f...`), the committed R493 locus fixture (`eval/fixtures/longmemeval-fact-locus.json`),
the committed R514 selective-index fixture (`eval/fixtures/longmemeval-selective-index-r514.json`)
and the committed R524 record (`poc-longmemeval-query-expansion-r524`).

## The claim under test

R524 rewrote 22 coverage-miss questions with one `deepseek-flash` call each (CNY 0.0086) and moved
top-5 gold-session coverage from 30 to 61 of 69, full-cover from 4 to 15 of 22 and covered 6 of the
8 R523 recoveries. It closed with `expansion-viable`: a query-side rewrite is a deployable selector
candidate, and R525 prices it on the whole split against the CNY 6 arm ceiling R514 enforced.

R514 retired the *lexical* selector on price: at CNY 6 only top-1 fits, and under the lexical
ranking top-1 covered 6 of the 8 recoveries against a gate of 8. The rewrite changes only the query
and therefore only the ranking. If the rewrite lifts answer recall and pulls the remaining recovery
evidence into an affordable k, the 500-task paired accuracy arm is worth buying (CNY 3–5). If it
does not, the selector is still the bottleneck and the next round is not a paired arm.

## What is measured

**Rankings (identical corpus, identical metric, only the query changes).**

| id | query | weights |
|---|---|---|
| `base` | the question's content tokens (R514 `rankSessions` verbatim) | 1 per matched token |
| `idf` | question tokens **∪** the reply's expansion terms | `1 + ln((N+1)/(df+1))` per token |

`base` is a control and must reproduce the committed R514 fixture's `ansRank` and `tokRank` for all
500 tasks. `idf` is the registered primary condition.

**Paid run.** For each of the 500 released tasks, one `deepseek-flash` call (`thinking` off, 160-token
completion cap) with the R524 prompt and parser verbatim. Ceilings **550 calls, CNY 1.00**;
peak-rate worst case checked before every call; the record stores each reply verbatim and the replay
rebuilds every derived field from the replies, the released split, the locus fixture and the R514
fixture.

**Priced grid.** For k ∈ {1,2,3,5}:

- rewrite cost = measured from this run; extraction cost = planning bill at the R505 constants
  (4 chars/token, 120 overhead tokens, 256 output tokens per call) over the k selected sessions'
  characters, and anchor price at the R506 unit CNY 0.003593 per extraction call;
- `fitsCeiling` = rewrite cost + planning extraction cost ≤ CNY 6;
- `ansRecall` / `tokRecall` = tasks whose answer session / token-evidence session is inside top-k
  under `idf`, against the same counts under `base`;
- `missCovered` = of the 22 R506 coverage misses, tasks covered (answer or token session in top-k);
- `recoveredCovered` = of the 8 R506 recoveries, tasks covered; `projectedPp = 0.2 × recoveredCovered`.

## Prediction

- **P1 (control).** `base` reproduces all 500 R514 fixture rows; base `ansRecall` at k=1/2/3/5 =
  367/409/428/454 and base `tokRecall` = 301/341/354/361.
- **P2 (the model produces terms at split scale).** At least **450 of 500** replies parse to ≥ 8
  terms after question tokens are dropped, mean ≥ **10** terms per task.
- **P3 (recall lift).** `idf` `ansRecall[1]` ≥ **400** (base 367).
- **P4 (recoveries move).** `idf` `recoveredCovered[@1]` ≥ **7** (base 6) and `recoveredCovered[@2]` = **8**.
- **P5 (the gate is met).** Some k with `fitsCeiling` covers all **8** recoveries:
  `outcome = selector-dispatch`.
- **P6 (cost).** 500 rewrite calls cost between **CNY 0.15 and 0.35**, well inside the CNY 1.00 ceiling.

## Decision rule (fixed before the module is committed)

- `outcome = selector-dispatch` iff the run completes under both ceilings, `base` reproduces the
  R514 fixture, and some k priced at most CNY 6 covers all 8 recoveries. Then R526 buys the
  500-task paired accuracy arm at the best affordable k.
- `outcome = selector-revise` iff a k fits CNY 6 but none covers all 8 recoveries: the rewrite
  selector is not yet worth a paired arm, and the next round reworks the selector.
- `outcome = selector-insufficient` iff no k fits CNY 6.
- `outcome = incomplete` otherwise (stop before plan, ceiling refusal, base mismatch).

## Refutation

- **P1 is refuted** if any of the 500 base ranks differs from the R514 fixture: the control failed
  and the record is `incomplete`.
- **The vocabulary reading is refuted at split scale** if `idf` lifts nothing over `base` while P2
  holds.
- **P5 is refuted** if no affordable k covers the recoveries.
- **The measurement is refuted** if `--check` refuses a byte of drift or the run stops before 500
  tasks.
- **Bounds.** The projection `0.2 pp` per recovered task is a gate, not a result; this round buys
  selection coverage only. No accuracy claim is made from it, and no extraction, pack, reader or
  judge call is bought.

## Amendment (2027-01-02, after the run, zero new calls)

The registered rule is existential over k: `selector-dispatch` iff *some* k priced at most CNY 6
covers all 8 recoveries. The first committed build checked only the first affordable row (top-1,
which covers 7) and therefore read `selector-revise` on a record whose top-2 row fits CNY 6 and
covers 8 of 8. The module was corrected to pick the affordable row with the highest
`recoveredCovered` (ties to the smaller k); every item, grid cell, total and provenance field of
the paid record was verified byte-identical to the artifact, and the record was rebuilt from its
stored replies with zero new model calls. The run cost, replies, ceilings and grid are unchanged.

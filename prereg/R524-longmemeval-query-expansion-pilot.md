---
id: R524-longmemeval-query-expansion-pilot
step: R524
opened: 2027-01-02
arms: query-expansion-selector-probe
sample: 22
gates: ceilingRespected,planComplete,promptsHashed
---

# R524 — can a query-side rewrite put the gold evidence sessions inside the top-k a deployable selector can afford?

**Registered** 2027-01-02, before the query-expansion module exists and before the paid dispatch
is sent, on the committed R523 oracle-breadth fixture and record, the R520 probe fixture and the
released LongMemEval-S split (sha256 of the release `fbad039f...`).

## The claim under test

R523 fed every gold evidence session of the 22 coverage misses to R506's extraction contract,
unchanged, and recovered **8 of 22**. That closed the write-side question: with the evidence
present, the notes, the pack and the reader work. It also closed the "just feed more lexical
top-k" idea: R514's lexical selector covers only **30 of the 69 gold sessions** in its top-5,
fully covers **4 of 22** tasks at top-5, and fully covers **1 of the 8 recovered tasks** at top-5
(`goldAtK` k=1..5 = 10/19/22/30, k=8 41, k=10 43).

One hypothesis explains the gap, and it is a vocabulary gap rather than a ranking bug: the questions
name categories and events ("What kitchen appliance did I buy 10 days ago?", answer **a smoker**)
while the evidence session states the concrete item in another wording ("I just got a smoker
today"). A lexical selector cannot bridge `appliance` to `smoker`; a model asked at query time can
at least propose the vocabulary a memory would use.

This round buys the cheapest test of that hypothesis: **one model call per task (22 calls)** that
rewrites the question into search terms, followed by the same deterministic ranking over the same
haystack. Nothing else changes — no extraction, no pack, no reader, no judge — because the claim is
about *selection*, and the instrument is the rank of each gold session.

## What is measured

**Conditions (identical corpus, identical metric, only the query changes).**

| id | query | weights |
|---|---|---|
| `base` | the question's content tokens (R514 `rankSessions`) | 1 per matched token |
| `idf` | question tokens **∪** the reply's expansion terms | `1 + ln((N+1)/(df+1))` per token |
| `count` | question tokens **∪** the reply's expansion terms | 1 per matched token |

`base` is R514's selector verbatim and must reproduce the committed `goldRanks` of all 22 targets
(R523 fixture) — a control, not a claim. `idf` is the registered primary condition: rare evidence
words outrank the question words that every session shares (`how`, `many`, `what`).

**Paid run.** For each of the 22 targets, one `deepseek-flash` call (`thinking` off, 160-token
completion cap), prompt: the question with its question date plus the instruction to list up to 20
lowercase search terms a diary-style memory answering the question would likely contain, excluding
words already in the question. Terms are parsed by the same tokenizer the evaluator uses
(`contentTokens`), deduplicated, capped at 24, and every term already in the question is dropped.
Ceilings: **30 calls, CNY 0.05**, peak-rate worst case checked before every call. The record stores
each reply verbatim; the replay rebuilds every derived field from the reply and the released corpus.

**Instruments.** Per target: expansion terms, the 1-based rank of each gold session under each
condition (`ranks.base/idf/count`), `termsInGold` (expand terms that literally occur in a gold
session). Aggregates over the 69 gold sessions and the 22 tasks for k ∈ {1,2,3,5,8,10}:
`goldAtK` (gold sessions inside top-k), `fullCoverAtK` (tasks whose every gold session is inside
top-k), `recoveredCoverAtK` (same, restricted to the 8 tasks R523 recovered).

## Prediction

- **P1 (control).** `base` reproduces all 22 committed `goldRanks` exactly; `goldAtK` k=1/2/3/5/8/10
  = 10/19/22/30/41/43, `fullCoverAtK[5]` = 4, `recoveredCoverAtK[5]` = 1.
- **P2 (the model does produce terms).** At least **20 of 22** replies yield ≥ 8 terms after the
  question tokens are dropped, and the mean is ≥ **10** terms per task.
- **P3 (terms touch the evidence at all).** Mean `termsInGold` ≥ **1.0** per task — the rewrite is
  not purely generic (`kitchen`, `bought`, `days`).
- **P4 (the primary condition moves the needle).** `idf.goldAtK[5]` ≥ **33 of 69** (base 30), and
  `idf.fullCoverAtK[5]` ≥ **5 of 22** (base 4).
- **P5 (the viability gate fails).** The registered gate — `idf.fullCoverAtK[5] >= 10` **and**
  `idf.recoveredCoverAtK[5] >= 5` — is **not** met: a query-side rewrite alone cannot lift the
  recovered tasks' full evidence into a top-5 feed.
- **Cost.** 22 calls, CNY between **0.01 and 0.04**, inside the 30-call / CNY 0.05 ceiling.

## Decision rule (fixed before the module exists)

- `outcome = expansion-viable` iff the run completes under both ceilings, `baseReproduces` is true,
  `idf.fullCoverAtK[5] >= 10` and `idf.recoveredCoverAtK[5] >= 5`. Then a query-side rewrite is a
  deployable selector candidate and R525 prices the 500-task arm (22 → 500 rewrite calls plus the
  top-k extractions) against the CNY 6 arm ceiling.
- `outcome = expansion-partial` iff not viable, but `idf.fullCoverAtK[10] >= 12` or
  `idf.recoveredCoverAtK[10] >= 4`. Then R525 prices the deeper feed the partial grid implies
  (rewrite + top-k at the depth the grid says buys the recoveries) before any full-split purchase.
- `outcome = expansion-insufficient` iff neither holds: the selector vocabulary gap is not closable
  by rewriting the query, and the next lever is a write-time index whose representation the reader
  can match (chunk/summary embedding or a fact index priced in R525), not a query-side rewrite.
- `outcome = incomplete` otherwise (stop before the plan, a ceiling refusal, a base mismatch).

## Refutation

- **The vocabulary reading is refuted** if `idf` moves nothing (`goldAtK[5] <= base`) while `P2` and
  `P3` hold: the model proposed evidence vocabulary and the ranker still could not use it.
- **P5 is refuted** if the viability gate is met — then the rewrite is a deployable lever and the
  next round is a full-split arm rather than a write-time index.
- **The measurement is refuted** if `base` fails to reproduce the committed `goldRanks`, if
  `--check` refuses a byte of drift, or if the run stops before all 22 targets are dispatched.
- **The projection is bounded**: a task is 0.2 pp on the 500-task split; this pilot measures
  selection coverage, not accuracy, and no accuracy claim is made from it.
- **Cost of a deployable version**: 500 rewrite calls per split (one per task) at the same 160-token
  cap, plus the extractions the chosen top-k requires; the rewrite half is priced from this run's
  measured per-call cost, not from a list-rate guess.

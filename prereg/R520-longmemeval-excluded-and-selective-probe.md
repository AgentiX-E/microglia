---
id: R520-longmemeval-excluded-and-selective-probe
step: R520
opened: 2027-01-01
arms: cortex-notes-extract-session-stem-time-budget48k-pilot, cortex-notes-window-stem-time-budget48k
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R520 — the last two unmeasured levers: dissect the excluded 19, then buy a 22-task k=1 selective probe

**Registered** 2027-01-01, before the excluded-anatomy fixture is derived and before any R520 API
call is dispatched, on the released LongMemEval-S fixture (sha256 `fbad039f…`), the R493 fact-locus
fixture (`eval/fixtures/longmemeval-fact-locus.json`), the R502 residual-ledger fixture
(`eval/fixtures/longmemeval-residual-ledger.json`), the R500 48k-arm record
(`eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json`), the R506 extract-pilot record
(`eval/results/poc-longmemeval-extract-pilot-r506.json`), the R507 abstention-signals record
(`eval/results/poc-longmemeval-abstention-signals-r507.json`) and the R514 selective-index record
(`eval/results/poc-longmemeval-selective-index-r514.json`).

## The claim under test

R519 closed the shared write-side index at CNY 68.3774 and 448/500 = 89.6%. Of the 60 residual
misses of the claimed R500 48k arm (440/500 = 88.0%), 19 comprehension misses were closed by R518's
reader branch, 22 coverage misses are the target of write-side extraction, and **19 excluded misses**
(10 tokenless, 6 abstention, 3 preference) have never been anatomised. At the same time R514's
zero-call table says the affordable query-time selector `k=1` covers 6 of R506's 8 recoveries at
CNY 2.4514 for 500 tasks, but that is an upper bound: no answer has ever been generated from a
`k=1` notes pack.

Two arms are registered here, one zero-call and one paid:

- **Arm A (zero calls, CNY 0).** Anatomise the excluded 19 from committed records: reply shape,
  per-reason accuracy ceiling in percentage points, token usage, judge-only wrong cases, and whether
  any deployable free signal can separate a recoverable subset from the 440 already-correct tasks
  without turning correct answers into refusals.
- **Arm B (paid, ceiling CNY 0.5).** Run the exact R514 `k=1` lexical selector on the same 22
  coverage misses R506 bought, with one extraction call per task plus one answer and one judge call
  per task (**66 calls maximum, 80-call hard cap, CNY 0.5 hard cap, off-peak only**). Measure the
  realised recovery count against R506's 8/22 and against R514's 6/8 covered upper bound, and
  record the exact bill. This is a probe, not a 500-task arm: it exists to decide whether to buy the
  CNY 2.4514 full split.

## What is measured

**Arm A.** The 19 rows where R502's registered precedence (`abstention` → `preference` →
`tokenless`) marks a miss. For each row: reason, question type, pack characters, reply characters,
answer completion and cached tokens, judge verdict, deterministic token-overlap hit, and a
deterministic reply shape (`refusal`, `hedged`, `enumeration`, `numeric`, `entity`, `other`) from
fixed lexical markers. Aggregates: ceiling in pp by reason (6 = 1.2 pp, 3 = 0.6 pp, 10 = 2.0 pp;
19 = 3.8 pp), shape × reason cross-tab, judge-only wrong count, and cross-check against the
committed R507 free pack-overlap signals (best net −1). A free signal is deployable only if it
reaches a positive net on the 500-task split; R507's in-sample cutoffs are already optimistic.

**Arm B.** For each of the 22 coverage-miss task ids derived from R502 (the same ids as
`eval/fixtures/longmemeval-extract-pilot-r506.json`), select the single top-ranked session by
R514's deterministic lexical score (distinct question content tokens present in the session text;
ties broken by haystack order). Call `buildSessionExtractPrompt` on that one session, build the
notes pack with R506's `packOfNotes`, render `renderLongMemEvalPrompt` with `memory-only` / `plain`,
and judge with `longMemEvalJudgePrompt` when the answer parses. Every prompt is hashed; the record
is rebuilt from stored replies and compared byte for byte. The ceiling is checked before every call
with the peak-rate worst-case bound, and a task cut by a refusal is dropped rather than stored
half-answered.

## Prediction

- **Arm A.** No deployable free signal produces a positive net: the excluded 19 are a harm trade-off
  (suppressing a fluent wrong answer also suppresses correct answers on the 440), so the arm
  outcome is `retire` and **no paid arm is authorised from Arm A**. At least 2 of the 19 will be
  judge-only wrong (`deterministicCorrect` true, `judgeCorrect` false), showing that the harness
  ceiling is not purely a pack-content problem.
- **Arm B.** The 22-task probe stays inside CNY 0.5 (about CNY 0.2–0.3 at 66 calls) and off-peak,
  recovers more than 0 and fewer than 6 of R506's 8 recoveries — below R514's 6/8 covered upper
  bound, because a covered session is necessary but not sufficient for extraction to recover the
  answer. The `k=1` full-split price CNY 2.4514 therefore buys fewer than 6/8 × 1.6 pp = 1.2 pp,
  and a 500-task purchase is not justified unless the probe's realised gain clears the registered
  go/no-go rule below.

## Decision rule (fixed before the record is built)

- **Arm A.** The fixture validates iff 19 rows match R502's excluded population, reasons are in
  `{abstention, preference, tokenless}`, and all numeric fields are finite non-negative integers.
  `outcome = retire` iff every deployable free signal has `net <= 0` and the R507 cross-check holds;
  otherwise `outcome = candidate` and no purchase is implied without a new registration.
- **Arm B.** Dispatch is authorised once, with `ceiling_calls = 80`, `ceiling_cny = 0.5`,
  `model = deepseek-flash`, off-peak only, and `stop` in `{completed, call-ceiling, cost-ceiling}`.
  A full 500-task `k=1` purchase is authorised **only** if `stop = completed`, all 22 tasks are
  answered and judged, the realised recovery count ≥ 4 of R506's 8, and the total CNY ≤ 0.5.
  Otherwise the selective-index branch is retired and no further spend is made.

## Refutation

- **Arm A refuted.** A free signal with positive net on the 500-task split, or a reply-shape census
  showing the excluded 19 are mostly confident fabrications rather than refusals/computations,
  refutes the claim that this pool is a harm trade-off.
- **Arm B refuted.** Realised recoveries ≥ 6 of 8 (matching R514's covered upper bound), or < 1 of
  8, would refute the prediction that covered sessions are necessary but not sufficient. A cost
  above CNY 0.5 would refute the 66-call off-peak price estimate.
- **Replay.** If any recorded number is not recomputable from stored replies, or either `--check`
  refuses a byte of drift, every number in both records is refuted.

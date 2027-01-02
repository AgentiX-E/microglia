---
id: R526-longmemeval-rewrite-arm
step: R526
opened: 2027-01-02
arms: rewrite-top2-extract-paired-500
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R526 — does the rewrite selector's top-2 extraction arm beat the claimed 48k arm on the 500-task split?

**Registered** 2027-01-02, before the paid dispatch is sent, on the released LongMemEval-S split
(sha256 `fbad039f...`), the committed R493 locus fixture (`eval/fixtures/longmemeval-fact-locus.json`),
the committed R514 selective-index fixture (`eval/fixtures/longmemeval-selective-index-r514.json`)
and the committed R500 record (`poc-memory-lane-full-lme-window-budget48k-r500`, 440/500 = 88.0%,
sha256 `e967aacd...`), staged as the baseline.

## The claim under test

R524 and R525 moved the selector to the query side: one `deepseek-flash` call rewrites a question
into search terms and the idf-weighted ranker over the same haystack lifts answer-session recall at
top-2 from 409 to 471 of 500 and covers all eight R506 recoveries at top-2, at a priced plan of
CNY 5.1727 inside the CNY 6 arm ceiling. R506 showed a write-side fact index — one extraction call
per session, notes stored as cortex memories, the claimed 48k read side unchanged — recovers 8 of
22 coverage misses when every session is extracted; extracting every session on the full split is
unaffordable (CNY 98.65), which is why the selector has to choose the sessions first.

This round buys the 500-task paired accuracy arm R525 authorised. The treatment adds, per released
task: one rewrite call, two extraction calls on the top two sessions the idf rewrite ranking
selects, one answer call from the extracted notes with the claimed 48k read side unchanged
(stemming, 48 hits, 48,000 characters, memory-only pack, plain answer), and one judge call with
the ported official LongMemEval prompt (thinking off, 512 tokens). The baseline is the committed
R500 48k record (440/500 = 88.0%), staged exactly as R503 staged it; the pair is an exact
two-sided McNemar test over the 500 tasks.

## What is measured

**Paired accuracy.** Treatment outcomes against the staged R500 board over the same 500 tasks:
gains, losses, net, delta pp, discordance, exact two-sided McNemar p and the Wilson interval on
the discordant split. Registered gates: **net >= +1.5 pp (>= 8 tasks) on top of significance**
(p < 0.05), all calls off-peak, the bill inside the ceilings (3,000 calls / CNY 9.00), every
parsed answer judged, every prompt hashed, and the staged baseline carrying an outcome for every
task whose true count equals its committed 440.

**Selection instrument.** The same record reports the run's own rewrite terms against the locus
fixture at k = 2: `ansRecall`, `tokRecall`, `missCovered` (of 22 R514 coverage misses) and
`recoveredCovered` (of 8 R514 recoveries), so the accuracy pair and the selector reading can be
compared on one run.

**Paid run.** 500 tasks x 5 calls = 2,500 planned calls, ceilings **3,000 calls / CNY 9.00**,
peak-rate worst case reserved before every call, off-peak dispatch, concurrency 4, the record
storing every reply verbatim. The replay rebuilds terms, selection, notes, pack, prompt hashes,
costs, totals, pair, gains and losses by type, gates and verdict from the stored replies.

## Prediction

- **P1 (the rewrite terms parse at split scale).** Every one of the 500 tasks parses to at least one
  term; the run's `ansRecall` at k = 2 is at least **440 of 500** (R525 run: 471).
- **P2 (the notes are not empty).** Total notes across the run is at least **2,000** (mean >= 4 per
  task); empty extractions stay under 10% of the 1,000 extraction calls.
- **P3 (the arm is affordable).** Total treatment spend is between **CNY 3.00 and CNY 9.00**, inside
  the registered ceiling.
- **P4 (the pair is decisive).** The treatment beats 440/500 by at least **+1.5 pp** with exact
  McNemar p under 0.05 (`outcome = claim`), i.e. `gain - loss >= 8` on the staged board.
- **P5 (the harm is named).** If the arm retires, `losses` is non-zero and concentrated in the task
  types whose evidence lies outside the top two sessions (`multi-session` and `temporal-reasoning`).

## Decision rule (fixed before the module is committed)

- `outcome = claim` iff both ceilings hold, the plan completes (500 tasks), every parsed answer is
  judged, fewer than 11 answers are unparsed, every call is off-peak, the staged baseline holds,
  `deltaPp >= +1.5 pp` with `net >= 8`, and exact McNemar p < 0.05. The arm then displaces the 48k
  arm as the claimed memory configuration and the next step is the eval-first product proposal that
  moves the rewrite selector into cortex's session retrieval entry.
- `outcome = retire` iff any gate fails otherwise: the rewrite-selector top-2 extraction arm loses
  to the claimed 48k arm on the registered rule and the next round returns to a selection-only
  design (rewrite-ranked sessions with verbatim evidence, no extraction compression) or a different
  write side.
- `outcome = answer_allowance` iff more than 10 of 500 answers are unparsed: the answer allowance,
  not the mechanism, is the finding.
- `outcome = incomplete` iff the run stops before the plan (call or cost ceiling, or missing judge).

## Amendment (2027-01-02, written before the re-dispatch)

The first paid dispatch (run `53263072661`) completed all 500 tasks, but its stored per-call usage
was built by differencing the shared client accumulator around each call. With four tasks in flight
a call's accumulator difference includes tokens from concurrent calls that finished while it waited,
so the recorded bill (CNY 21.7483) overcounts the true spend and fails `ceilingRespected` even
though the gate reserved the worst case from the true accumulator before every call and therefore
kept true spend inside the CNY 9.00 ceiling. The accuracy board of that run (299/500, net -141, exact
McNemar p 0, outcome `retire`) is unaffected and remains an observation, but its spend fields and
verdict are not admissible evidence because the instrument was wrong.

The module now bills each turn from the usage the provider reported on that reply, with a
concurrency regression test in which every reply is delayed behind the next request. The arm is
re-dispatched under this same registration, the same ceilings and the same inputs; the first
record is discarded and never committed. No gate, prediction or threshold changes.

## Refutation

- **P1-P3 are refuted** if the record shows zero terms, fewer than 2,000 notes, or a bill outside the
  predicted band.
- **P4 is refuted** if the delta misses the gate or p >= 0.05; the claim then fails and the arm
  retires.
- **The measurement is refuted** if `--check` refuses a byte of drift or the run stops before 500
  tasks.
- **Bounds.** The staged baseline is the committed R500 board, not a fresh draw; R512's replication
  (439/500) bounds how far a redraw can move the baseline, and the treatment is the only fresh arm.
  Every call is priced from stored usage on the committed rate card at 7.2 CNY/USD.
